import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowRight,
  BedDouble,
  Bell,
  Building2,
  CalendarClock,
  Check,
  Home,
  Info,
  Lock,
  Plus,
} from 'lucide-react-native';
import { OwnerAccessNotice } from '../../src/components/owner/OwnerAccessNotice';
import {
  BedOccupancyCard,
  ListingBreakdownCard,
  ViewsVisitsChartCard,
} from '../../src/components/owner/OwnerOverviewCharts';
import {
  Badge,
  Body,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Skeleton,
} from '../../src/components/ui';
import {
  useOwnerAccess,
  useOwnerAnalytics,
  useOwnerDashboard,
} from '../../src/hooks/use-owner-access';
import { useScreenFocus } from '../../src/hooks/use-screen-focus';
import {
  ATTENTION_LIST_LIMIT,
  type OwnerAnalyticsRange,
  type OwnerNeedsAttention,
} from '../../src/lib/owner-dashboard-api';
import { useAuth } from '../../src/providers/auth-context';
import { useOptionalNotifications } from '../../src/providers/notifications-context';
import { tokens as t } from '../../src/theme';

function getGreeting(fullName: string | undefined): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-IN', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }).format(new Date()),
  );
  const salutation =
    hour >= 5 && hour < 12
      ? 'Good morning'
      : hour >= 12 && hour < 17
        ? 'Good afternoon'
        : 'Good evening';
  const firstName = fullName?.trim().split(/\s+/)[0];
  return firstName ? `${salutation}, ${firstName}` : salutation;
}

export default function OwnerOverviewScreen() {
  const { user, sessionGeneration } = useAuth();
  if (user?.role !== 'owner') return null;
  return <OwnerOverview key={`${user.id}:${sessionGeneration}`} accountStatus={user.status} />;
}

function OwnerOverview({ accountStatus }: { accountStatus: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [range, setRange] = useState<OwnerAnalyticsRange>('30d');
  const access = useOwnerAccess();
  const dashboard = useOwnerDashboard(access, accountStatus);
  const analytics = useOwnerAnalytics(access, range);
  const notifications = useOptionalNotifications();
  const unreadNotifications = notifications?.unreadCount ?? null;
  const notificationsError = notifications?.error ?? null;

  useFocusEffect(
    useCallback(() => {
      if (!access.approved) return undefined;
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, [access.approved]),
  );

  const reload = async () => {
    if (access.canRead) {
      await Promise.all([
        dashboard.refetch({ cancelRefetch: false }),
        analytics.refetch({ cancelRefetch: false }),
      ]);
    } else if (access.authActive && !access.refused) {
      await access.profileQuery.refetch({ cancelRefetch: false });
    }
  };
  useScreenFocus(() => void reload());

  const notificationsStat = (
    <Card>
      <View
        accessible
        accessibilityLabel={`Notifications: ${unreadNotifications === null ? '—' : unreadNotifications}`}
      >
        <Body muted>Notifications</Body>
        <Text style={styles.fallbackValue}>
          {unreadNotifications === null ? '—' : String(unreadNotifications)}
        </Text>
      </View>
      <Body muted>
        {unreadNotifications === null
          ? notificationsError
            ? 'Notifications could not be loaded right now.'
            : 'Checking for unread notifications…'
          : unreadNotifications > 0
            ? 'Unread updates on your listings, visits, or application.'
            : 'No unread notifications right now.'}
      </Body>
      <Button
        label={
          unreadNotifications !== null && unreadNotifications > 0
            ? `Notifications (${unreadNotifications})`
            : 'Notifications'
        }
        variant="secondary"
        onPress={() => router.push('/owner/notifications' as Href)}
      />
    </Card>
  );

  if (!access.approved) {
    return (
      <OwnerAccessNotice
        access={access}
        title="Overview"
        approvalMessage="Once your Owner application is approved, you can list properties and follow them here."
        footer={
          <>
            {notificationsStat}
            <Button
              label="My reports"
              variant="secondary"
              onPress={() => router.push('/owner/reports' as Href)}
            />
          </>
        }
      />
    );
  }

  const { data } = dashboard;
  const fullName = access.profileQuery.data?.profile.full_name;
  const greeting = getGreeting(fullName);
  const approvedCount = data?.listing_counts.approved ?? 0;
  const totalCount = data?.listing_counts.total ?? 0;
  const pendingVisits = data?.pending_visit_requests_count ?? 0;
  const loadedProps = data?.properties ?? [];
  const totalBeds = loadedProps.reduce((sum, p) => sum + p.total_beds, 0);
  const openBeds = loadedProps.reduce((sum, p) => sum + p.available_beds, 0);
  const isPartialBeds = Boolean(data && data.total_properties > loadedProps.length);
  const attentionTotal = data
    ? data.needs_attention.changes_requested.length +
      data.needs_attention.stale_availability.length +
      data.needs_attention.pending_visits.length
    : 0;
  const showUnreadDot = unreadNotifications !== null && unreadNotifications > 0;

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={t.colors.violet}
            onRefresh={() => {
              setRefreshing(true);
              void reload().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        {/* Solid Deep Navy curved hero header (intentionally no purple glow) */}
        <View style={[styles.hero, { paddingTop: Math.max(insets.top, 16) + 8 }]}>
          <View style={styles.heroTopRow}>
            <View style={styles.verifiedPill}>
              <Check size={12} color="#047857" strokeWidth={3} accessible={false} />
              <Text style={styles.verifiedText}>Verified Host</Text>
            </View>

            <View style={styles.heroIconGroup}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Explore stays"
                onPress={() => router.push('/')}
                style={styles.heroIconBtn}
              >
                <Home size={18} color="#ffffff" accessible={false} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  showUnreadDot ? `Notifications, ${unreadNotifications} unread` : 'Notifications'
                }
                onPress={() => router.push('/owner/notifications' as Href)}
                style={styles.heroIconBtn}
              >
                <Bell size={18} color="#ffffff" accessible={false} />
                {showUnreadDot ? <View style={styles.bellDot} /> : null}
              </Pressable>
            </View>
          </View>

          <Text accessibilityRole="header" style={styles.heroTitle}>
            {greeting}
          </Text>
          <Text style={styles.heroSubtitle}>
            {data
              ? `${approvedCount} ${approvedCount === 1 ? 'live stay' : 'live stays'} · Sikkim`
              : 'Your listings, visit requests and bed availability'}
          </Text>

          <View style={styles.heroCtaRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add property"
              onPress={() => router.push('/owner/properties/new' as Href)}
              style={styles.addPropertyPill}
            >
              <Plus size={16} color={t.colors.navy} strokeWidth={2.5} accessible={false} />
              <Text style={styles.addPropertyText}>Add property</Text>
            </Pressable>
          </View>
        </View>

        {/* Main content body overlapping bottom curve of navy hero */}
        <View style={styles.body}>
          {!data ? (
            dashboard.isError ? (
              <View style={styles.sectionGap}>
                <ErrorState message={dashboard.error.message} onRetry={() => void reload()} />
                {notificationsStat}
              </View>
            ) : (
              <View style={styles.sectionGap}>
                <Skeleton />
                {notificationsStat}
              </View>
            )
          ) : (
            <>
              {/* Overlapping 2x2 Bento KPI Grid */}
              <View style={styles.kpiGrid}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Listings: ${totalCount}`}
                  onPress={() => router.push('/owner/properties' as Href)}
                  style={styles.kpiCard}
                >
                  <View style={[styles.kpiIconWell, { backgroundColor: '#ede9fe' }]}>
                    <Building2 size={18} color={t.colors.violet} accessible={false} />
                  </View>
                  <View style={styles.kpiTextCol}>
                    <Text style={styles.kpiLabel}>Listings</Text>
                    <Text style={styles.kpiValue}>{totalCount}</Text>
                    <View style={[styles.kpiPill, { backgroundColor: '#dcfce7' }]}>
                      <Text style={[styles.kpiPillText, { color: '#047857' }]}>
                        {approvedCount} Live
                      </Text>
                    </View>
                  </View>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Pending visit requests: ${pendingVisits}`}
                  onPress={() => router.push('/owner/visits' as Href)}
                  style={styles.kpiCard}
                >
                  <View style={[styles.kpiIconWell, { backgroundColor: '#fef3c7' }]}>
                    <CalendarClock size={18} color="#d97706" accessible={false} />
                  </View>
                  <View style={styles.kpiTextCol}>
                    <Text style={styles.kpiLabel}>Pending visits</Text>
                    <Text style={styles.kpiValue}>{pendingVisits}</Text>
                    <View
                      style={[
                        styles.kpiPill,
                        { backgroundColor: pendingVisits > 0 ? '#fef3c7' : '#f1f5f9' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.kpiPillText,
                          { color: pendingVisits > 0 ? '#92400e' : '#475569' },
                        ]}
                      >
                        {pendingVisits > 0 ? 'Waiting' : 'All clear'}
                      </Text>
                    </View>
                  </View>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Beds open: ${openBeds} of ${totalBeds}`}
                  onPress={() => router.push('/owner/availability' as Href)}
                  style={styles.kpiCard}
                >
                  <View style={[styles.kpiIconWell, { backgroundColor: '#dcfce7' }]}>
                    <BedDouble size={18} color="#059669" accessible={false} />
                  </View>
                  <View style={styles.kpiTextCol}>
                    <Text style={styles.kpiLabel}>Beds open</Text>
                    <Text style={styles.kpiValue}>
                      {openBeds}
                      <Text style={styles.kpiSlash}> / {totalBeds}</Text>
                    </Text>
                    <Text style={styles.kpiCaption}>
                      {isPartialBeds ? 'Loaded stays' : 'Available'}
                    </Text>
                  </View>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Notifications: ${unreadNotifications === null ? '—' : unreadNotifications}`}
                  onPress={() => router.push('/owner/notifications' as Href)}
                  style={styles.kpiCard}
                >
                  <View style={[styles.kpiIconWell, { backgroundColor: '#ffe4e6' }]}>
                    <Bell size={18} color="#e11d48" accessible={false} />
                  </View>
                  <View style={styles.kpiTextCol}>
                    <Text style={styles.kpiLabel}>Notifications</Text>
                    <Text style={styles.kpiValue}>
                      {unreadNotifications === null ? '—' : String(unreadNotifications)}
                    </Text>
                    <Text style={styles.kpiCaption} numberOfLines={1}>
                      {unreadNotifications === null
                        ? notificationsError
                          ? 'Unavailable'
                          : 'Checking…'
                        : unreadNotifications > 0
                          ? `${unreadNotifications} unread`
                          : 'All caught up'}
                    </Text>
                  </View>
                </Pressable>
              </View>

              {dashboard.isError ? (
                <Badge
                  label="Couldn’t refresh. Showing the last loaded information."
                  tone="warning"
                />
              ) : null}

              {data.listing_counts.total === 0 ? (
                <View style={styles.sectionGap}>
                  <EmptyState
                    title="No listings yet"
                    message="Create your first PG or hostel to start receiving visit requests."
                  />
                  <Button
                    label="Create property"
                    onPress={() => router.push('/owner/properties/new' as Href)}
                  />
                </View>
              ) : (
                <>
                  <ViewsVisitsChartCard
                    range={range}
                    onChangeRange={setRange}
                    analytics={analytics.data}
                    isLoading={analytics.isLoading}
                    isError={analytics.isError}
                    onRetry={() => void analytics.refetch({ cancelRefetch: false })}
                  />

                  <BedOccupancyCard
                    totalBeds={totalBeds}
                    availableBeds={openBeds}
                    approvedCount={approvedCount}
                    isPartial={isPartialBeds}
                  />

                  <ListingBreakdownCard counts={data.listing_counts} />
                </>
              )}

              {/* Needs attention */}
              <View style={styles.sectionGap}>
                <View style={styles.sectionHeader}>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>
                    Needs attention
                  </Text>
                  {attentionTotal > 0 ? (
                    <View style={styles.countBadge}>
                      <Text style={styles.countBadgeText}>{attentionTotal}</Text>
                    </View>
                  ) : null}
                </View>
                <NeedsAttention
                  items={data.needs_attention}
                  staleThresholdDays={data.stale_threshold_days}
                />
              </View>

              {/* Understated honest Student Enquiries status row */}
              <View
                accessible
                accessibilityLabel="Enquiries: Not available yet"
                style={styles.enquiriesRow}
              >
                <View style={styles.enquiriesLeft}>
                  <Lock size={15} color={t.colors.slate} accessible={false} />
                  <View style={styles.enquiriesTextCol}>
                    <Text style={styles.enquiriesTitle}>Student Enquiries</Text>
                    <Text style={styles.enquiriesNote}>
                      Messages from students are not part of the app yet.
                    </Text>
                  </View>
                </View>
                <View style={styles.enquiriesPill}>
                  <Text style={styles.enquiriesPillText}>Not available yet</Text>
                </View>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function NeedsAttention({
  items,
  staleThresholdDays,
}: {
  items: OwnerNeedsAttention;
  staleThresholdDays: number;
}) {
  const router = useRouter();
  const { changes_requested: changes, stale_availability: stale, pending_visits: visits } = items;
  if (changes.length + stale.length + visits.length === 0) {
    return (
      <View style={styles.caughtUpCard}>
        <View style={styles.caughtUpIcon}>
          <Check size={16} color="#047857" strokeWidth={2.5} accessible={false} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.caughtUpTitle}>You’re all caught up</Text>
          <Text style={styles.caughtUpSub}>
            No requested changes, outdated bed counts or waiting visits.
          </Text>
        </View>
      </View>
    );
  }
  const capped = [changes, stale, visits].some((list) => list.length >= ATTENTION_LIST_LIMIT);
  return (
    <View style={styles.attentionList}>
      {changes.map((item) => (
        <AttentionCard key={`changes-${item.property_id}`} name={item.property_name}>
          <View style={[styles.attnPill, { backgroundColor: '#fef3c7' }]}>
            <Info size={12} color="#92400e" accessible={false} />
            <Text style={[styles.attnPillText, { color: '#92400e' }]}>Changes requested</Text>
          </View>
          {item.review_notes ? <Text style={styles.attnNote}>{item.review_notes}</Text> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Fix requested changes for ${item.property_name}`}
            onPress={() => router.push(`/owner/properties/${item.property_id}/edit` as Href)}
            style={styles.attnPrimaryBtn}
          >
            <Text style={styles.attnPrimaryText}>Fix requested changes</Text>
            <ArrowRight size={14} color="#ffffff" accessible={false} />
          </Pressable>
        </AttentionCard>
      ))}
      {stale.map((item) => (
        <AttentionCard key={`stale-${item.property_id}`} name={item.property_name}>
          <View style={[styles.attnPill, { backgroundColor: '#fef3c7' }]}>
            <Info size={12} color="#92400e" accessible={false} />
            <Text style={[styles.attnPillText, { color: '#92400e' }]}>
              {item.last_availability_update_at === null
                ? 'Availability has never been confirmed'
                : `Availability is more than ${staleThresholdDays} days old`}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Update beds for ${item.property_name}`}
            onPress={() =>
              router.push(
                `/owner/availability?property=${encodeURIComponent(item.property_id)}` as Href,
              )
            }
            style={styles.attnSecondaryBtn}
          >
            <Text style={styles.attnSecondaryText}>Update beds</Text>
            <ArrowRight size={14} color={t.colors.navy} accessible={false} />
          </Pressable>
        </AttentionCard>
      ))}
      {visits.map((item) => (
        <AttentionCard key={`visits-${item.property_id}`} name={item.property_name}>
          <View style={styles.visitAttnRow}>
            <View style={[styles.attnPill, { backgroundColor: '#dbeafe' }]}>
              <Text style={[styles.attnPillText, { color: '#1e40af' }]}>
                {item.pending_count} {item.pending_count === 1 ? 'visit request' : 'visit requests'}{' '}
                waiting
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Review visit requests for ${item.property_name}`}
              onPress={() => router.push('/owner/visits' as Href)}
              style={styles.attnPrimaryBtn}
            >
              <Text style={styles.attnPrimaryText}>Review visits</Text>
              <ArrowRight size={14} color="#ffffff" accessible={false} />
            </Pressable>
          </View>
        </AttentionCard>
      ))}
      {capped ? (
        <Text style={styles.cappedNote}>
          Only the first {ATTENTION_LIST_LIMIT} listings of each kind are shown. More may appear as
          you work through these.
        </Text>
      ) : null}
    </View>
  );
}

function AttentionCard({ name, children }: { name: string; children: ReactNode }) {
  return (
    <View style={styles.attnCard}>
      <Text style={styles.attnName}>{name}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#f6f6fb',
  },
  scrollContent: {
    paddingBottom: 24,
  },
  hero: {
    backgroundColor: t.colors.navy,
    paddingHorizontal: 16,
    paddingBottom: 46,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    gap: 6,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#dcfce7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  verifiedText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: '#047857',
  },
  heroIconGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
  bellDot: {
    position: 'absolute',
    top: 7,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#f43f5e',
    borderWidth: 1.5,
    borderColor: t.colors.navy,
  },
  heroTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 25,
    lineHeight: 32,
    color: '#ffffff',
  },
  heroSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: 'rgba(255,255,255,0.8)',
  },
  heroCtaRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  addPropertyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
  },
  addPropertyText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.navy,
  },
  body: {
    paddingHorizontal: 12,
    marginTop: -28,
    gap: 12,
  },
  sectionGap: {
    gap: 10,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  kpiCard: {
    width: '48.6%',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e7e5f0',
    padding: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  kpiIconWell: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  kpiTextCol: {
    flex: 1,
    gap: 2,
  },
  kpiLabel: {
    fontFamily: t.fonts.medium,
    fontSize: 11,
    color: t.colors.slate,
  },
  kpiValue: {
    fontFamily: t.fonts.bold,
    fontSize: 19,
    lineHeight: 24,
    color: t.colors.navy,
  },
  kpiSlash: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.slate,
  },
  kpiPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    marginTop: 2,
  },
  kpiPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 10,
  },
  kpiCaption: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.slate,
    marginTop: 2,
  },
  fallbackValue: {
    fontFamily: t.fonts.heading,
    fontSize: 28,
    lineHeight: 36,
    color: t.colors.navy,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 2,
    marginTop: 2,
  },
  sectionTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    color: t.colors.navy,
  },
  countBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#fef3c7',
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: '#92400e',
  },
  attentionList: {
    gap: 10,
  },
  attnCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e7e5f0',
    padding: 14,
    gap: 10,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  attnName: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.navy,
  },
  attnNote: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
  },
  visitAttnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  attnPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  attnPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
  },
  attnPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: t.colors.violet,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  attnPrimaryText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: '#ffffff',
  },
  attnSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#f4f2fb',
    borderWidth: 1,
    borderColor: '#dfd9f3',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  attnSecondaryText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.navy,
  },
  cappedNote: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.slate,
    paddingHorizontal: 4,
  },
  caughtUpCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#bbf7d0',
    padding: 14,
  },
  caughtUpIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#dcfce7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  caughtUpTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: '#065f46',
  },
  caughtUpSub: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
    marginTop: 1,
  },
  enquiriesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e7e5f0',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  enquiriesLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  enquiriesTextCol: {
    flex: 1,
  },
  enquiriesTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.navy,
  },
  enquiriesNote: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.slate,
  },
  enquiriesPill: {
    backgroundColor: '#f1f5f9',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    flexShrink: 0,
  },
  enquiriesPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: '#475569',
  },
});
