import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { VISIT_MAX_OFFSET, type Visit, type VisitAction } from '../../../visits';
import { OwnerAccessNotice } from '../../src/components/owner/OwnerAccessNotice';
import { ReportSheet, type ReportTarget } from '../../src/components/reports/ReportSheet';
import { Screen } from '../../src/components/screen';
import { Button, EmptyState, Heading, Skeleton } from '../../src/components/ui';
import { VisitActionDialog } from '../../src/components/visits/VisitActionDialog';
import { VisitCard } from '../../src/components/visits/VisitCard';
import { InlineNotice } from '../../src/components/visits/VisitStatusBadge';
import { useOwnerAccess } from '../../src/hooks/use-owner-access';
import { useScreenFocus } from '../../src/hooks/use-screen-focus';
import { ApiError } from '../../src/lib/api-client';
import { refuseOwnerAccess } from '../../src/lib/owner-access';
import { isAccountWideDenial } from '../../src/lib/owner-wizard-session';
import { useNow } from '../../src/lib/visit-form';
import {
  pendingVisitsQueryKey,
  visitHistoryQueryKey,
  type VisitActionPayload,
} from '../../src/lib/visits-api';
import { useVisitsQueryClient, useVisitsSession } from '../../src/lib/visits-session';
import { useAuth } from '../../src/providers/auth-context';
import { tokens as t } from '../../src/theme';

const OTHER_VISITS_PAGE_SIZE = 50;

/** Holds the report sheet above the visits, which other views replace while access is rechecked. */
export default function OwnerVisitsScreen() {
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const closeReport = useCallback(() => setReportTarget(null), []);
  return (
    <>
      <OwnerVisits onReport={setReportTarget} />
      <ReportSheet target={reportTarget} onClose={closeReport} />
    </>
  );
}

function OwnerVisits({ onReport }: { onReport: (target: ReportTarget) => void }) {
  const { user, status: authStatus, sessionGeneration, credentialForUser } = useAuth();
  const access = useOwnerAccess();

  const viewer = useMemo(
    () => (user && user.role === 'owner' ? { role: 'owner' as const, userId: user.id } : null),
    [user],
  );
  const [session, snapshot] = useVisitsSession(viewer, sessionGeneration);
  const queryClient = useVisitsQueryClient();
  const now = useNow();

  const [refreshing, setRefreshing] = useState(false);
  const [approvalError, setApprovalError] = useState<{
    scopeKey: string;
    message: string;
  } | null>(null);
  const scopeKey = `${user?.id ?? ''}:${sessionGeneration}`;
  const approvalGuard = useRef<{ scopeKey: string; seq: number } | null>(null);
  useLayoutEffect(() => {
    approvalGuard.current = { scopeKey, seq: 0 };
    return () => {
      approvalGuard.current = null;
    };
  }, [scopeKey]);
  const transientApprovalError =
    approvalError?.scopeKey === scopeKey ? approvalError.message : null;

  const accessReady = Boolean(
    session &&
    user &&
    user.role === 'owner' &&
    access.canRead &&
    !access.refused &&
    !access.profileQuery.isError &&
    transientApprovalError === null,
  );
  const pendingQuery = useQuery({
    queryKey: pendingVisitsQueryKey(user?.id ?? '', sessionGeneration),
    queryFn: ({ signal }) =>
      session!.readAll(() => credentialForUser(user!.id), queryClient, signal, {
        status: 'pending',
        allowUnlock: false,
      }),
    enabled: accessReady,
  });

  const historyQuery = useInfiniteQuery({
    queryKey: visitHistoryQueryKey(user?.id ?? '', sessionGeneration),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      session!.readPage(
        () => credentialForUser(user!.id),
        queryClient,
        pageParam,
        OTHER_VISITS_PAGE_SIZE,
        signal,
        { allowUnlock: false },
      ),
    getNextPageParam: (last, _pages, offset) => {
      const next = offset + OTHER_VISITS_PAGE_SIZE;
      return next < last.total && next <= VISIT_MAX_OFFSET ? next : undefined;
    },
    enabled: accessReady,
  });

  useScreenFocus(() => {
    if (accessReady) {
      void pendingQuery.refetch({ cancelRefetch: false });
      void historyQuery.refetch({ cancelRefetch: false });
    } else if (access.authActive && !access.refused && !access.approved) {
      void access.profileQuery.refetch({ cancelRefetch: false });
    }
  });

  const { loadedIds, historyIncomplete } = useMemo(() => {
    const ids = new Set<string>(pendingQuery.data?.ids ?? []);
    const historySeen = new Set<string>();
    let incompleteHistory = false;
    const pages = historyQuery.data?.pages ?? [];
    const firstTotal = pages[0]?.total;
    for (const page of pages) {
      if (firstTotal !== undefined && page.total !== firstTotal) {
        incompleteHistory = true;
      }
      for (const id of page.ids) {
        if (historySeen.has(id)) {
          incompleteHistory = true;
        }
        historySeen.add(id);
        ids.add(id);
      }
    }
    return { loadedIds: ids, historyIncomplete: incompleteHistory };
  }, [historyQuery.data?.pages, pendingQuery.data?.ids]);

  const knownVisits = useMemo(
    () =>
      [...loadedIds]
        .map((id) => snapshot.known[id]?.visit)
        .filter((visit): visit is Visit => visit !== undefined),
    [loadedIds, snapshot.known],
  );

  const activeDialog = snapshot.activeDialog;
  const dialogVisit = activeDialog ? (snapshot.known[activeDialog.visitId]?.visit ?? null) : null;

  // The provider invalidates old credentials synchronously, even before the next
  // commit. Guard identity also distinguishes remounts with the same scope.
  const beginApproval = () => {
    const guard = approvalGuard.current;
    if (!guard || guard.scopeKey !== scopeKey || !user) return null;
    const seq = ++guard.seq;
    return () => {
      if (approvalGuard.current !== guard || guard.seq !== seq) return false;
      try {
        return Boolean(credentialForUser(user.id));
      } catch {
        return false;
      }
    };
  };

  const runProfileRecovery = async (isCurrent = beginApproval()) => {
    if (!isCurrent?.()) return;
    try {
      const result = await access.profileQuery.refetch({ cancelRefetch: true });
      if (!isCurrent()) return;
      if (result.isSuccess && result.data) {
        if (result.data.account.owner_application_status === 'approved') {
          setApprovalError(null);
        } else {
          const latest = approvalGuard.current;
          if (latest) latest.seq += 1;
          setApprovalError(null);
          session?.closeDialog();
        }
        return;
      }
      if (result.error) {
        const message =
          result.error instanceof Error && result.error.message
            ? result.error.message
            : 'We could not verify your Owner access right now.';
        setApprovalError({ scopeKey, message });
      }
    } catch {
      // Cancelled or rejected refetch: sequence guard prevents stale state updates.
    }
  };

  if (
    access.refused ||
    (access.profileQuery.data !== undefined && !access.profileQuery.isError && !access.approved)
  ) {
    return (
      <OwnerAccessNotice
        access={access}
        title="Visits"
        approvalMessage="Once your Owner application is approved, you can review and respond to student visit requests here."
      />
    );
  }

  if (transientApprovalError !== null || access.profileQuery.isError) {
    const errorMessage =
      transientApprovalError ??
      (access.profileQuery.error instanceof Error && access.profileQuery.error.message
        ? access.profileQuery.error.message
        : 'We could not verify your Owner access right now.');
    return (
      <Screen title="Visits" subtitle="Could not verify owner status" safeBottom={false}>
        <View style={styles.errorBox}>
          <InlineNotice tone="error" message={errorMessage} />
          <Button
            label="Retry"
            loading={access.profileQuery.isFetching}
            onPress={() => void runProfileRecovery()}
          />
        </View>
      </Screen>
    );
  }

  if (!access.approved) {
    return (
      <OwnerAccessNotice
        access={access}
        title="Visits"
        approvalMessage="Once your Owner application is approved, you can review and respond to student visit requests here."
      />
    );
  }

  const confirmOwnerApproval = async (): Promise<boolean> => {
    if (!accessReady || !session || !user) return false;
    const isCurrent = beginApproval();
    if (!isCurrent) return false;
    if (!isCurrent()) return false;
    try {
      await session.ensureOwnerApproved(() => credentialForUser(user.id));
      if (!isCurrent()) return false;
      setApprovalError(null);
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      if (isAccountWideDenial(error) && error instanceof ApiError) {
        const latest = approvalGuard.current;
        if (latest) latest.seq += 1;
        setApprovalError(null);
        session.closeDialog();
        refuseOwnerAccess(access.scope, error.message, error.code);
      } else {
        // Transient approval-check failure: conceal visits immediately without waiting for
        // profileQuery.isError, while preserving same-session drafts and uncertainty locks.
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'We could not verify your Owner access right now.';
        setApprovalError({ scopeKey, message });
        await runProfileRecovery(isCurrent);
      }
      return false;
    }
  };

  const handleRefresh = async () => {
    if (!accessReady || !session || !user) return;
    setRefreshing(true);
    try {
      const ok = await confirmOwnerApproval();
      if (!ok) return;
      await Promise.all([
        pendingQuery.refetch({ cancelRefetch: false }),
        historyQuery.refetch({ cancelRefetch: false }),
      ]);
      if (Object.values(snapshot.writes).some((w) => w.problem?.locked)) {
        await session.readAll(() => credentialForUser(user.id), queryClient, undefined, {
          allowUnlock: true,
        });
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleLoadMore = async () => {
    if (!accessReady || !historyQuery.hasNextPage || historyQuery.isFetchingNextPage) return;
    const ok = await confirmOwnerApproval();
    if (!ok) return;
    await historyQuery.fetchNextPage();
  };

  const handleActionPress = async (visit: Visit, action: VisitAction) => {
    if (!user || !session) return;
    if (action === 'accept') {
      await session.performAction(() => credentialForUser(user.id), queryClient, visit, 'accept', {
        action: 'accept',
      });
      return;
    }
    session.openDialog(visit.id, action);
  };

  const handleActionSubmit = async (
    visit: Visit,
    action: VisitAction,
    payload: VisitActionPayload,
  ) => {
    if (!user || !session) return;
    const ok = await session.performAction(
      () => credentialForUser(user.id),
      queryClient,
      visit,
      action,
      payload,
    );
    if (ok) {
      session.closeDialog();
    }
  };

  const handleCheckStatus = async (visitId: string) => {
    if (!user || !session) return;
    const ok = await confirmOwnerApproval();
    if (!ok) return;
    await session.checkStatus(() => credentialForUser(user.id), queryClient, {
      kind: 'visit',
      visitId,
    });
  };

  const pendingVisits = knownVisits.filter((visit) => visit.status === 'pending');
  const otherVisits = knownVisits.filter((visit) => visit.status !== 'pending');

  const loaded = pendingQuery.isSuccess || historyQuery.isSuccess;
  const loading = pendingQuery.isLoading || historyQuery.isLoading;
  const firstError = pendingQuery.error ?? historyQuery.error;
  const loadError =
    pendingQuery.isError || historyQuery.isError
      ? firstError instanceof Error && firstError.message
        ? firstError.message
        : 'We could not load visit requests right now.'
      : null;
  const pendingIncomplete = pendingQuery.data?.incomplete === true;
  const incomplete = pendingIncomplete || historyIncomplete;
  const pendingCountUncertain = incomplete || pendingQuery.isError || historyQuery.isError;
  const otherCountUncertain =
    incomplete || historyQuery.isError || historyQuery.hasNextPage === true;
  const isLoadingInitial = loading && !loaded;
  const showEmptyAll =
    knownVisits.length === 0 && !incomplete && !loadError && !historyQuery.hasNextPage;

  return (
    <View style={styles.wrapper}>
      <Screen
        title="Visits"
        subtitle="Review incoming visit requests and manage scheduled tours"
        safeBottom={false}
        onRefresh={() => void handleRefresh()}
        refreshing={refreshing}
      >
        {isLoadingInitial ? (
          <View style={styles.skeletons}>
            <Skeleton />
            <Skeleton />
          </View>
        ) : loadError && !loaded ? (
          <View style={styles.errorBox}>
            <InlineNotice tone="error" message={loadError} />
            <Button label="Try again" variant="secondary" onPress={() => void handleRefresh()} />
          </View>
        ) : (
          <View style={styles.content}>
            {loadError ? <InlineNotice tone="error" message={loadError} /> : null}
            {incomplete ? (
              <InlineNotice
                tone="warning"
                message="Some older visits could not be loaded right now. Pull down to refresh."
              />
            ) : null}

            {showEmptyAll ? (
              <EmptyState
                title="No visit requests yet"
                message="When students request in-person visits for your approved listings, they will appear here for you to accept or suggest another time."
              />
            ) : (
              <>
                <View style={styles.section}>
                  <Heading>
                    {pendingCountUncertain
                      ? 'Pending requests'
                      : `Pending requests (${pendingVisits.length})`}
                  </Heading>
                  {pendingVisits.length === 0 && !pendingCountUncertain ? (
                    <InlineNotice tone="info" message="No pending visit requests right now." />
                  ) : (
                    pendingVisits.map((visit) => (
                      <VisitCard
                        key={visit.id}
                        visit={visit}
                        role="owner"
                        now={now}
                        write={snapshot.writes[visit.id]}
                        notice={snapshot.notices[visit.id]}
                        checking={snapshot.checking === visit.id}
                        onAction={(v, a) => void handleActionPress(v, a)}
                        onCheckStatus={(id) => void handleCheckStatus(id)}
                        onReport={onReport}
                      />
                    ))
                  )}
                </View>

                {otherVisits.length > 0 || historyQuery.hasNextPage ? (
                  <View style={styles.section}>
                    <Heading>
                      {otherCountUncertain
                        ? 'Other visits'
                        : `Other visits (${otherVisits.length})`}
                    </Heading>
                    {otherVisits.map((visit) => (
                      <VisitCard
                        key={visit.id}
                        visit={visit}
                        role="owner"
                        now={now}
                        write={snapshot.writes[visit.id]}
                        notice={snapshot.notices[visit.id]}
                        checking={snapshot.checking === visit.id}
                        onAction={(v, a) => void handleActionPress(v, a)}
                        onCheckStatus={(id) => void handleCheckStatus(id)}
                        onReport={onReport}
                      />
                    ))}
                    {historyQuery.hasNextPage ? (
                      <Button
                        label={historyQuery.isFetchingNextPage ? 'Loading more…' : 'Load more'}
                        variant="secondary"
                        loading={historyQuery.isFetchingNextPage}
                        disabled={historyQuery.isFetchingNextPage}
                        onPress={() => void handleLoadMore()}
                      />
                    ) : null}
                  </View>
                ) : null}
              </>
            )}
          </View>
        )}
      </Screen>

      <VisitActionDialog
        visible={
          activeDialog !== null &&
          dialogVisit !== null &&
          access.approved &&
          !access.refused &&
          !access.profileQuery.isError &&
          transientApprovalError === null
        }
        visit={dialogVisit}
        action={activeDialog?.action ?? null}
        role="owner"
        revalidating={authStatus === 'loading'}
        session={session}
        snapshot={snapshot}
        now={now}
        onClose={() => session?.closeDialog()}
        onSubmit={handleActionSubmit}
        onCheckStatus={handleCheckStatus}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    backgroundColor: t.colors.ivory,
  },
  content: {
    gap: t.spacing.xl,
  },
  section: {
    gap: t.spacing.md,
  },
  skeletons: {
    gap: t.spacing.md,
  },
  errorBox: {
    gap: t.spacing.md,
  },
});
