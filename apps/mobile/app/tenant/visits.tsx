import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { AlertCircle, Calendar, Mail } from 'lucide-react-native';
import { isActiveVisitStatus, type Visit, type VisitAction } from '../../../visits';
import { BottomTabBar } from '../../src/components/bottom-tab-bar';
import { ReportSheet, type ReportTarget } from '../../src/components/reports/ReportSheet';
import { useFloatingTabBarSpace } from '../../src/components/floating-tab-bar';
import { SavedStateCard } from '../../src/components/saved/saved-screen-parts';
import { ConnectionBadges } from '../../src/components/screen';
import { SegmentedTabs, tenantCard } from '../../src/components/tenant-ui';
import { Button } from '../../src/components/ui';
import { VisitActionDialog } from '../../src/components/visits/VisitActionDialog';
import { VisitCard } from '../../src/components/visits/VisitCard';
import { InlineNotice } from '../../src/components/visits/VisitStatusBadge';
import { useScreenFocus } from '../../src/hooks/use-screen-focus';
import { formatAuthError, resendVerificationApi } from '../../src/lib/auth-api';
import { propertyRoute } from '../../src/lib/linking';
import { useNow } from '../../src/lib/visit-form';
import { allVisitsQueryKey, type VisitActionPayload } from '../../src/lib/visits-api';
import {
  hasActiveVisitForProperty,
  useVisitsQueryClient,
  useVisitsSession,
} from '../../src/lib/visits-session';
import { useOptionalAuth } from '../../src/providers/auth-context';
import { useSession } from '../../src/providers/session-context';
import { tokens as t } from '../../src/theme';

const CANVAS_BG = '#f6f6fb';
const TABS = ['Upcoming and open', 'Past'] as const;
type TabKey = (typeof TABS)[number];

/** The white header stays in place while everything under it scrolls. */
function VisitsPage({
  openCount,
  bottomSpace,
  refreshing = false,
  onRefresh,
  children,
}: {
  /** Null until the visits are loaded. */
  openCount: number | null;
  bottomSpace: number;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <>
      <View testID="visits-header" style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerText}>
          <Text accessibilityRole="header" style={styles.pageTitle}>
            Visits
          </Text>
          <Text style={styles.pageSubtitle}>Track room tours and owner replies</Text>
        </View>
        {openCount !== null ? (
          <View testID="visits-open-count" style={styles.countPill}>
            <Text style={styles.countPillText}>{`${openCount} open`}</Text>
          </View>
        ) : null}
      </View>
      <ScrollView
        testID="visits-scroll"
        style={styles.canvas}
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={t.colors.violet}
              colors={[t.colors.violet]}
            />
          ) : undefined
        }
      >
        <ConnectionBadges />
        {children}
      </ScrollView>
    </>
  );
}

function LoadingCard({ message }: { message: string }) {
  return (
    <View testID="visits-loading" style={styles.loadingCard}>
      <ActivityIndicator size="small" color={t.colors.violet} />
      <Text style={styles.loadingText}>{message}</Text>
    </View>
  );
}

/**
 * Holds the report sheet above the signed-in view, which is unmounted while the session is
 * rechecked, so a report being written is kept.
 */
export default function TenantVisitsScreen() {
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const closeReport = useCallback(() => setReportTarget(null), []);
  // Dark status bar icons on the white header; other screens may have left them light.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('dark', true);
    }, []),
  );
  return (
    <>
      <TenantVisits onReport={setReportTarget} />
      <ReportSheet target={reportTarget} onClose={closeReport} />
    </>
  );
}

function TenantVisits({ onReport }: { onReport: (target: ReportTarget) => void }) {
  const router = useRouter();
  const auth = useOptionalAuth();
  const { isGuest, setIntendedDestination } = useSession();

  const handleSignIn = () => {
    setIntendedDestination('/tenant/visits');
    router.push('/auth/login');
  };

  const handleSignUp = () => {
    setIntendedDestination('/tenant/visits');
    router.push('/auth/signup');
  };

  if (isGuest || !auth) {
    return (
      <View style={styles.screenWrapper}>
        <VisitsPage openCount={null} bottomSpace={t.spacing.lg}>
          <SavedStateCard
            testID="visits-guest"
            icon={<Calendar size={24} color={t.colors.violet} accessible={false} />}
            title="Schedule & manage campus visits"
            message="Sign in to book in-person room inspections, verify accommodation amenities, and track confirmation status directly with property owners."
          >
            <Button label="Sign in to your account" onPress={handleSignIn} />
            <Button label="Create student account" variant="secondary" onPress={handleSignUp} />
            <Button
              label="Browse available stays"
              variant="ghost"
              onPress={() => router.push('/search' as Href)}
            />
          </SavedStateCard>
        </VisitsPage>
        <BottomTabBar activeTab="visits" />
      </View>
    );
  }

  return <AuthenticatedTenantVisits onReport={onReport} />;
}

function AuthenticatedTenantVisits({ onReport }: { onReport: (target: ReportTarget) => void }) {
  const router = useRouter();
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const authStatus = auth?.status ?? 'guest';
  const sessionGeneration = auth?.sessionGeneration ?? 0;
  const credentialForUser = auth?.credentialForUser ?? (() => null);
  const refreshSession = auth?.refreshSession ?? (async () => {});

  const viewer = useMemo(
    () => (user && user.role === 'tenant' ? { role: 'tenant' as const, userId: user.id } : null),
    [user],
  );
  const [session, snapshot] = useVisitsSession(viewer, sessionGeneration);
  const queryClient = useVisitsQueryClient();
  const { fontScale } = useWindowDimensions();
  const stackTimeline = fontScale >= 1.6;
  const now = useNow();
  const tabBarSpace = useFloatingTabBarSpace();

  const [activeTab, setActiveTab] = useState<TabKey>('Upcoming and open');
  const [dialogTarget, setDialogTarget] = useState<{
    visitId: string;
    action: VisitAction;
  } | null>(null);
  // By visit, so a status log stays open when its card moves to the other tab.
  const [openLogs, setOpenLogs] = useState<ReadonlySet<string>>(() => new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [refreshingVerification, setRefreshingVerification] = useState(false);
  const explicitRecoveryRef = useRef(false);

  const canRead = Boolean(
    session &&
    user &&
    user.role === 'tenant' &&
    user.email_verified &&
    authStatus === 'authenticated',
  );
  const visitsQuery = useQuery({
    queryKey: allVisitsQueryKey(user?.id ?? '', sessionGeneration),
    queryFn: ({ signal }) => {
      const allowUnlock = explicitRecoveryRef.current;
      explicitRecoveryRef.current = false;
      return session!.readAll(() => credentialForUser(user!.id), queryClient, signal, {
        allowUnlock,
      });
    },
    enabled: canRead,
  });

  useScreenFocus(() => {
    if (canRead) {
      void visitsQuery.refetch({ cancelRefetch: false });
    }
  });

  const handleRefresh = async () => {
    if (!canRead) return;
    setRefreshing(true);
    explicitRecoveryRef.current = true;
    try {
      await visitsQuery.refetch({ cancelRefetch: false });
    } finally {
      explicitRecoveryRef.current = false;
      setRefreshing(false);
    }
  };

  const handleResendVerification = async () => {
    if (resending || !user?.email) return;
    setResending(true);
    setResendMessage(null);
    setResendError(null);
    try {
      const res = await resendVerificationApi(user.email);
      setResendMessage(res.message || 'Verification email sent. Check your inbox.');
    } catch (err) {
      setResendError(formatAuthError(err));
    } finally {
      setResending(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (refreshingVerification) return;
    setRefreshingVerification(true);
    try {
      await refreshSession();
    } finally {
      setRefreshingVerification(false);
    }
  };

  const toggleLog = (visitId: string) =>
    setOpenLogs((current) => {
      const next = new Set(current);
      if (!next.delete(visitId)) next.add(visitId);
      return next;
    });

  const openProperty = (slug: string) =>
    router.push(propertyRoute({ slug, institutionId: null }) as Href);

  const handleActionPress = (visit: Visit, action: VisitAction) => {
    session?.setDraft(visit.id, { dialog: action });
    setDialogTarget({ visitId: visit.id, action });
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
      setDialogTarget(null);
    }
  };

  const handleCheckStatus = async (visitId: string) => {
    if (!user || !session) return;
    await session.checkStatus(() => credentialForUser(user.id), queryClient, {
      kind: 'visit',
      visitId,
    });
  };

  const dialogVisit = dialogTarget ? (snapshot.known[dialogTarget.visitId]?.visit ?? null) : null;
  const knownVisits = useMemo(
    () => Object.values(snapshot.known).map((entry) => entry.visit),
    [snapshot.known],
  );
  const upcomingVisits = useMemo(
    () => knownVisits.filter((v) => isActiveVisitStatus(v.status)),
    [knownVisits],
  );
  const pastVisits = useMemo(
    () => knownVisits.filter((v) => !isActiveVisitStatus(v.status)),
    [knownVisits],
  );
  const displayedVisits = activeTab === 'Upcoming and open' ? upcomingVisits : pastVisits;

  const loaded = visitsQuery.isSuccess;
  const loading = visitsQuery.isLoading;
  const loadError = visitsQuery.isError
    ? visitsQuery.error instanceof Error && visitsQuery.error.message
      ? visitsQuery.error.message
      : 'We could not load your visits right now.'
    : null;
  const incomplete = visitsQuery.data?.incomplete === true;
  const isLoadingInitial =
    authStatus === 'authenticated' && user?.email_verified === true && loading && !loaded;

  return (
    <View style={styles.screenWrapper}>
      <VisitsPage
        openCount={loaded ? upcomingVisits.length : null}
        bottomSpace={tabBarSpace}
        onRefresh={() => void handleRefresh()}
        refreshing={refreshing}
      >
        {user && !user.email_verified ? (
          <View style={styles.verifyCard}>
            <View style={styles.verifyHeader}>
              <Mail size={22} color={t.colors.violet} accessible={false} />
              <Text style={styles.verifyTitle}>Verify your email to view and book visits</Text>
            </View>
            <Text style={styles.verifyText}>
              Your account ({user.email}) must be verified before you can schedule or manage
              property visits.
            </Text>
            {resendMessage ? <InlineNotice tone="success" message={resendMessage} /> : null}
            {resendError ? <InlineNotice tone="error" message={resendError} /> : null}
            <View style={styles.verifyActions}>
              <Button
                label={resending ? 'Sending…' : 'Resend verification email'}
                loading={resending}
                disabled={resending}
                onPress={() => void handleResendVerification()}
              />
              <Button
                label={refreshingVerification ? 'Checking…' : 'I’ve verified my email'}
                variant="secondary"
                loading={refreshingVerification}
                disabled={refreshingVerification}
                onPress={() => void handleRefreshVerification()}
              />
            </View>
          </View>
        ) : authStatus === 'loading' && !loaded ? (
          <LoadingCard message="Checking your session…" />
        ) : isLoadingInitial ? (
          <LoadingCard message="Loading your visits…" />
        ) : loadError && !loaded ? (
          <SavedStateCard
            testID="visits-error"
            icon={<AlertCircle size={24} color={t.colors.errorText} accessible={false} />}
            title="Couldn’t load your visits"
            message={loadError}
          >
            <Button
              label="Retry"
              onPress={() => void visitsQuery.refetch({ cancelRefetch: false })}
            />
          </SavedStateCard>
        ) : (
          <>
            {loadError ? <InlineNotice tone="error" message={loadError} /> : null}
            {incomplete ? (
              <InlineNotice
                tone="warning"
                message="Some older visits could not be loaded right now. Pull down to refresh."
              />
            ) : null}

            <SegmentedTabs options={TABS} value={activeTab} tone="navy" onChange={setActiveTab} />

            {displayedVisits.length === 0 ? (
              <SavedStateCard
                testID="visits-empty"
                icon={<Calendar size={24} color={t.colors.violet} accessible={false} />}
                title={
                  activeTab === 'Upcoming and open' ? 'No upcoming visits' : 'No past visits yet'
                }
                message={
                  activeTab === 'Upcoming and open'
                    ? 'Explore verified stays and tap Request a visit on any listing you want to see in person.'
                    : 'Completed, cancelled, or declined visits will appear here.'
                }
              >
                <Button label="Explore stays" onPress={() => router.push('/search' as Href)} />
              </SavedStateCard>
            ) : (
              <View style={stackTimeline ? styles.stackedList : styles.timelineList}>
                {displayedVisits.map((visit, idx) => (
                  <VisitCard
                    key={visit.id}
                    visit={visit}
                    role="tenant"
                    now={now}
                    write={snapshot.writes[visit.id]}
                    notice={snapshot.notices[visit.id]}
                    checking={snapshot.checking === visit.id}
                    canRequestAgain={!hasActiveVisitForProperty(snapshot.known, visit.property_id)}
                    isLast={idx === displayedVisits.length - 1}
                    stackTimeline={stackTimeline}
                    logOpen={openLogs.has(visit.id)}
                    onToggleLog={toggleLog}
                    onAction={handleActionPress}
                    onOpenProperty={openProperty}
                    onCheckStatus={(id) => void handleCheckStatus(id)}
                    onReport={onReport}
                    onReview={(slug) =>
                      router.push(
                        propertyRoute({ slug, institutionId: null, section: 'reviews' }) as Href,
                      )
                    }
                    onRequestAgain={openProperty}
                  />
                ))}
              </View>
            )}
          </>
        )}
      </VisitsPage>

      <VisitActionDialog
        visible={dialogTarget !== null && dialogVisit !== null}
        visit={dialogVisit}
        action={dialogTarget?.action ?? null}
        role="tenant"
        revalidating={authStatus === 'loading'}
        session={session}
        snapshot={snapshot}
        now={now}
        onClose={() => setDialogTarget(null)}
        onSubmit={handleActionSubmit}
        onCheckStatus={handleCheckStatus}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screenWrapper: { flex: 1, backgroundColor: CANVAS_BG },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#ecebf2',
    backgroundColor: t.colors.surface,
  },
  headerText: { flexShrink: 1 },
  pageTitle: { fontFamily: t.fonts.bold, fontSize: 24, lineHeight: 32, color: t.colors.navy },
  pageSubtitle: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 18, color: t.colors.slate },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
  },
  countPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.violetPressed,
  },
  canvas: { flex: 1, backgroundColor: CANVAS_BG },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingTop: 12,
    gap: 14,
  },
  stackedList: { gap: 14 },
  // The rail sits 2pt nearer the edge; its line needs the cards to bring their own gap.
  timelineList: { marginLeft: -2 },
  loadingCard: {
    ...tenantCard,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 18,
  },
  loadingText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.navy,
  },
  verifyCard: { ...tenantCard, gap: 12, padding: 18 },
  verifyHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  verifyTitle: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 22,
    color: t.colors.navy,
  },
  verifyText: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: t.colors.slate },
  verifyActions: { gap: 10 },
});
