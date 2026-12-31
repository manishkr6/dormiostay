import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { Calendar, Mail } from 'lucide-react-native';
import { isActiveVisitStatus, type Visit, type VisitAction } from '../../../visits';
import { BottomTabBar } from '../../src/components/bottom-tab-bar';
import { ReportSheet, type ReportTarget } from '../../src/components/reports/ReportSheet';
import { Screen } from '../../src/components/screen';
import { Button, EmptyState, Tabs } from '../../src/components/ui';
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

type TabKey = 'Upcoming and open' | 'Past';

/**
 * Holds the report sheet above the signed-in view, which is unmounted while the session is
 * rechecked, so a report being written is kept.
 */
export default function TenantVisitsScreen() {
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const closeReport = useCallback(() => setReportTarget(null), []);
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
        <Screen
          title="Scheduled Visits"
          subtitle="Manage upcoming room visits and physical property tours"
          safeBottom={false}
        >
          <View style={styles.guestCard}>
            <View style={styles.iconCircle}>
              <Calendar size={28} color={t.colors.violet} accessible={false} />
            </View>
            <Text style={styles.guestTitle}>Schedule & manage campus visits</Text>
            <Text style={styles.guestDescription}>
              Sign in to book in-person room inspections, verify accommodation amenities, and track
              confirmation status directly with property owners.
            </Text>
            <View style={styles.guestButtons}>
              <Button label="Sign in to your account" onPress={handleSignIn} />
              <Button label="Create student account" variant="secondary" onPress={handleSignUp} />
              <Button
                label="Browse available stays"
                variant="ghost"
                onPress={() => router.push('/search' as Href)}
              />
            </View>
          </View>
        </Screen>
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
  const now = useNow();

  const [activeTab, setActiveTab] = useState<TabKey>('Upcoming and open');
  const [dialogTarget, setDialogTarget] = useState<{
    visitId: string;
    action: VisitAction;
  } | null>(null);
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
      <Screen
        title="Scheduled Visits"
        subtitle="Manage upcoming room visits and physical property tours"
        safeBottom={false}
        onRefresh={() => void handleRefresh()}
        refreshing={refreshing}
      >
        {user && !user.email_verified ? (
          <View style={styles.verifyCard}>
            <View style={styles.verifyHeader}>
              <Mail size={22} color={t.colors.violet} accessible={false} />
              <Text style={styles.verifyTitle}>Verify your email to view and book visits</Text>
            </View>
            <Text style={styles.guestDescription}>
              Your account ({user.email}) must be verified before you can schedule or manage
              property visits.
            </Text>
            {resendMessage ? <InlineNotice tone="success" message={resendMessage} /> : null}
            {resendError ? <InlineNotice tone="error" message={resendError} /> : null}
            <View style={styles.guestButtons}>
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
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={t.colors.violet} />
            <Text style={styles.loadingText}>Checking your session…</Text>
          </View>
        ) : isLoadingInitial ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={t.colors.violet} />
            <Text style={styles.loadingText}>Loading your visits…</Text>
          </View>
        ) : loadError && !loaded ? (
          <View style={styles.errorBox}>
            <InlineNotice tone="error" message={loadError} />
            <Button
              label="Try again"
              variant="secondary"
              onPress={() => void visitsQuery.refetch({ cancelRefetch: false })}
            />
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

            <Tabs
              options={['Upcoming and open', 'Past']}
              value={activeTab}
              onChange={(value) => setActiveTab(value as TabKey)}
            />

            {displayedVisits.length === 0 ? (
              <View style={styles.list}>
                <EmptyState
                  title={
                    activeTab === 'Upcoming and open' ? 'No upcoming visits' : 'No past visits yet'
                  }
                  message={
                    activeTab === 'Upcoming and open'
                      ? 'Explore verified stays and tap Request a visit on any listing you want to see in person.'
                      : 'Completed, cancelled, or declined visits will appear here.'
                  }
                />
                {activeTab === 'Upcoming and open' ? (
                  <Button label="Explore stays" onPress={() => router.push('/search' as Href)} />
                ) : null}
              </View>
            ) : (
              <View style={styles.list}>
                {displayedVisits.map((visit) => (
                  <VisitCard
                    key={visit.id}
                    visit={visit}
                    role="tenant"
                    now={now}
                    write={snapshot.writes[visit.id]}
                    notice={snapshot.notices[visit.id]}
                    checking={snapshot.checking === visit.id}
                    canRequestAgain={!hasActiveVisitForProperty(snapshot.known, visit.property_id)}
                    onAction={handleActionPress}
                    onCheckStatus={(id) => void handleCheckStatus(id)}
                    onReport={onReport}
                    onReview={(slug) =>
                      router.push(
                        propertyRoute({ slug, institutionId: null, section: 'reviews' }) as Href,
                      )
                    }
                    onRequestAgain={(slug) =>
                      router.push(propertyRoute({ slug, institutionId: null }) as Href)
                    }
                  />
                ))}
              </View>
            )}
          </View>
        )}
      </Screen>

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
  screenWrapper: {
    flex: 1,
    backgroundColor: t.colors.ivory,
  },
  content: {
    gap: t.spacing.lg,
  },
  list: {
    gap: t.spacing.lg,
  },
  centered: {
    paddingVertical: t.spacing.section,
    alignItems: 'center',
    gap: t.spacing.md,
  },
  loadingText: {
    fontSize: 15,
    color: t.colors.slate,
  },
  errorBox: {
    gap: t.spacing.md,
  },
  guestCard: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.border,
    padding: t.spacing.xxl,
    alignItems: 'center',
    gap: t.spacing.md,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: t.colors.charcoal,
    textAlign: 'center',
  },
  guestDescription: {
    fontSize: 15,
    color: t.colors.slate,
    textAlign: 'center',
    lineHeight: 22,
  },
  guestButtons: {
    width: '100%',
    gap: t.spacing.sm,
    marginTop: t.spacing.sm,
  },
  verifyCard: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.border,
    padding: t.spacing.xl,
    gap: t.spacing.md,
  },
  verifyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing.sm,
  },
  verifyTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: t.colors.charcoal,
  },
});
