import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Home } from 'lucide-react-native';
import { VISIT_MAX_OFFSET, type Visit, type VisitAction } from '../../../visits';
import { OwnerAccessNotice } from '../../src/components/owner/OwnerAccessNotice';
import { ReportSheet, type ReportTarget } from '../../src/components/reports/ReportSheet';
import { Screen } from '../../src/components/screen';
import { Button, EmptyState, Skeleton } from '../../src/components/ui';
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

type VisitsFilter = 'all' | 'pending' | 'upcoming' | 'past';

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
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const stackTimeline = fontScale >= 1.6;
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
  const [filter, setFilter] = useState<VisitsFilter>('all');
  const [isFocused, setIsFocused] = useState(() => {
    const navWithFocus = navigation as unknown as { isFocused?: () => boolean };
    return navWithFocus.isFocused ? navWithFocus.isFocused() : true;
  });
  const [approvalError, setApprovalError] = useState<{
    scopeKey: string;
    message: string;
  } | null>(null);
  const scopeKey = `${user?.id ?? ''}:${sessionGeneration}`;
  const approvalGuard = useRef<{ scopeKey: string; seq: number } | null>(null);

  useEffect(() => {
    const navAny = navigation as unknown as {
      addListener?: (event: string, cb: () => void) => () => void;
    };
    const unsubFocus = navAny.addListener?.('focus', () => setIsFocused(true));
    const unsubBlur = navAny.addListener?.('blur', () => setIsFocused(false));
    return () => {
      unsubFocus?.();
      unsubBlur?.();
    };
  }, [navigation]);

  useEffect(() => {
    if (!isFocused || !access.approved || access.refused || access.profileQuery.isError) {
      return undefined;
    }
    setStatusBarStyle('light');
    return () => setStatusBarStyle('dark');
  }, [access.approved, access.profileQuery.isError, access.refused, isFocused]);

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
  const upcomingVisits = otherVisits.filter(
    (visit) =>
      visit.status === 'confirmed' ||
      visit.status === 'accepted' ||
      visit.status === 'reschedule_requested',
  );
  const pastVisits = otherVisits.filter(
    (visit) =>
      visit.status !== 'confirmed' &&
      visit.status !== 'accepted' &&
      visit.status !== 'reschedule_requested',
  );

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

  const filterOptions: { key: VisitsFilter; label: string; count: number; dot: string }[] = [
    { key: 'all', label: 'All', count: knownVisits.length, dot: t.colors.violet },
    { key: 'pending', label: 'Pending', count: pendingVisits.length, dot: '#d97706' },
    { key: 'upcoming', label: 'Confirmed', count: upcomingVisits.length, dot: '#059669' },
    { key: 'past', label: 'Past', count: pastVisits.length, dot: '#64748b' },
  ];

  const renderVisitList = (list: Visit[]) =>
    list.map((visit, index) => (
      <VisitCard
        key={visit.id}
        visit={visit}
        role="owner"
        now={now}
        write={snapshot.writes[visit.id]}
        notice={snapshot.notices[visit.id]}
        checking={snapshot.checking === visit.id}
        isLast={index === list.length - 1}
        stackTimeline={stackTimeline}
        onAction={(v, a) => void handleActionPress(v, a)}
        onCheckStatus={(id) => void handleCheckStatus(id)}
        onReport={onReport}
      />
    ));

  return (
    <View style={styles.wrapper}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={t.colors.violet}
            onRefresh={() => void handleRefresh()}
          />
        }
      >
        {/* Solid Deep Navy curved hero header (no purple glow) */}
        <View style={[styles.hero, { paddingTop: Math.max(insets.top, 16) + 8 }]}>
          <View style={styles.heroRow}>
            <View style={styles.heroTextCol}>
              <Text accessibilityRole="header" style={styles.heroTitle}>
                Visits
              </Text>
              <Text style={styles.heroSubtitle}>
                Review incoming requests and manage scheduled tours
              </Text>
            </View>
            <View style={styles.heroActions}>
              {loaded && !pendingCountUncertain ? (
                <View style={styles.pendingPill}>
                  <Text style={styles.pendingPillText}>{pendingVisits.length} pending</Text>
                </View>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Explore stays"
                onPress={() => router.push('/')}
                style={styles.heroIconBtn}
              >
                <Home size={18} color="#ffffff" accessible={false} />
              </Pressable>
            </View>
          </View>
        </View>

        {/* Interactive filter pill strip */}
        {!showEmptyAll && loaded ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterScroll}
            contentContainerStyle={styles.filterStrip}
          >
            {filterOptions.map((opt) => {
              const active = filter === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${opt.label} (${opt.count})`}
                  onPress={() => setFilter(opt.key)}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                >
                  {!active ? (
                    <View style={[styles.filterDot, { backgroundColor: opt.dot }]} />
                  ) : null}
                  <Text style={[styles.filterText, active && styles.filterTextActive]}>
                    {opt.label}
                  </Text>
                  <View style={[styles.filterCount, active && styles.filterCountActive]}>
                    <Text style={[styles.filterCountText, active && styles.filterCountTextActive]}>
                      {opt.count}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View style={styles.body}>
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
              ) : filter === 'all' ? (
                <>
                  <View style={styles.section}>
                    <View style={styles.sectionHead}>
                      <Text accessibilityRole="header" style={styles.sectionTitle}>
                        {pendingCountUncertain
                          ? 'Pending requests'
                          : `Pending requests (${pendingVisits.length})`}
                      </Text>
                    </View>
                    {pendingVisits.length === 0 && !pendingCountUncertain ? (
                      <InlineNotice tone="info" message="No pending visit requests right now." />
                    ) : (
                      <View style={styles.timelineList}>{renderVisitList(pendingVisits)}</View>
                    )}
                  </View>

                  {otherVisits.length > 0 || historyQuery.hasNextPage ? (
                    <View style={styles.section}>
                      <View style={styles.sectionHead}>
                        <Text accessibilityRole="header" style={styles.sectionTitle}>
                          {otherCountUncertain
                            ? 'Other visits'
                            : `Other visits (${otherVisits.length})`}
                        </Text>
                      </View>
                      <View style={styles.timelineList}>{renderVisitList(otherVisits)}</View>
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
              ) : (
                <View style={styles.section}>
                  {(() => {
                    const list =
                      filter === 'pending'
                        ? pendingVisits
                        : filter === 'upcoming'
                          ? upcomingVisits
                          : pastVisits;
                    if (list.length === 0) {
                      return (
                        <InlineNotice
                          tone="info"
                          message={`No ${filter === 'upcoming' ? 'confirmed' : filter} visits right now.`}
                        />
                      );
                    }
                    return <View style={styles.timelineList}>{renderVisitList(list)}</View>;
                  })()}
                  {filter !== 'pending' && historyQuery.hasNextPage ? (
                    <Button
                      label={historyQuery.isFetchingNextPage ? 'Loading more…' : 'Load more'}
                      variant="secondary"
                      loading={historyQuery.isFetchingNextPage}
                      disabled={historyQuery.isFetchingNextPage}
                      onPress={() => void handleLoadMore()}
                    />
                  ) : null}
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>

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
    backgroundColor: '#f6f6fb',
  },
  scrollContent: {
    paddingBottom: 24,
  },
  hero: {
    backgroundColor: t.colors.navy,
    paddingHorizontal: 16,
    paddingBottom: 34,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroTextCol: {
    flex: 1,
    gap: 2,
  },
  heroTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 25,
    lineHeight: 31,
    color: '#ffffff',
  },
  heroSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    color: 'rgba(255,255,255,0.78)',
  },
  heroActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pendingPill: {
    backgroundColor: '#fef3c7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pendingPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: '#92400e',
  },
  heroIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterScroll: {
    marginTop: -19,
    zIndex: 10,
    elevation: 6,
  },
  filterStrip: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e6f2',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  filterChipActive: {
    backgroundColor: t.colors.violet,
    borderColor: t.colors.violet,
  },
  filterDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  filterText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.navy,
  },
  filterTextActive: {
    color: '#ffffff',
  },
  filterCount: {
    backgroundColor: '#f1f5f9',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  filterCountActive: {
    backgroundColor: 'rgba(255,255,255,0.24)',
  },
  filterCountText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: t.colors.slate,
  },
  filterCountTextActive: {
    color: '#ffffff',
  },
  body: {
    paddingHorizontal: 12,
    paddingTop: 14,
  },
  content: {
    gap: 18,
  },
  section: {
    gap: 10,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 18,
    color: t.colors.navy,
  },
  timelineList: {
    gap: 12,
  },
  skeletons: {
    gap: t.spacing.md,
  },
  errorBox: {
    gap: t.spacing.md,
  },
});
