import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { type Href, useRouter } from 'expo-router';
import { Screen } from '../../src/components/screen';
import { OwnerAccessNotice } from '../../src/components/owner/OwnerAccessNotice';
import {
  Badge,
  Body,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Heading,
  Skeleton,
} from '../../src/components/ui';
import { useOwnerAccess, useOwnerDashboard } from '../../src/hooks/use-owner-access';
import { useScreenFocus } from '../../src/hooks/use-screen-focus';
import {
  ATTENTION_LIST_LIMIT,
  type OwnerListingCounts,
  type OwnerNeedsAttention,
} from '../../src/lib/owner-dashboard-api';
import { statusLabel, type PropertyStatus } from '../../src/lib/owner-properties-api';
import { useAuth } from '../../src/providers/auth-context';
import { useOptionalNotifications } from '../../src/providers/notifications-context';
import { tokens as t } from '../../src/theme';

const STATUSES: readonly PropertyStatus[] = [
  'approved',
  'pending_review',
  'changes_requested',
  'draft',
  'rejected',
  'suspended',
  'archived',
];

export default function OwnerOverviewScreen() {
  const { user, sessionGeneration } = useAuth();
  if (user?.role !== 'owner') return null;
  return <OwnerOverview key={`${user.id}:${sessionGeneration}`} accountStatus={user.status} />;
}

function OwnerOverview({ accountStatus }: { accountStatus: string }) {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const access = useOwnerAccess();
  const dashboard = useOwnerDashboard(access, accountStatus);
  const notifications = useOptionalNotifications();
  const unreadNotifications = notifications?.unreadCount ?? null;
  const notificationsError = notifications?.error ?? null;

  const notificationsStat = (
    <Stat
      title="Notifications"
      value={unreadNotifications === null ? '—' : String(unreadNotifications)}
      note={
        unreadNotifications === null
          ? notificationsError
            ? 'Notifications could not be loaded right now.'
            : 'Checking for unread notifications…'
          : unreadNotifications > 0
            ? 'Unread updates on your listings, visits, or application.'
            : 'No unread notifications right now.'
      }
      action={
        <Button
          label={
            unreadNotifications !== null && unreadNotifications > 0
              ? `Notifications (${unreadNotifications})`
              : 'Notifications'
          }
          variant="secondary"
          onPress={() => router.push('/owner/notifications' as Href)}
        />
      }
    />
  );

  const reload = async () => {
    if (access.canRead) await dashboard.refetch({ cancelRefetch: false });
    else if (access.authActive && !access.refused)
      await access.profileQuery.refetch({ cancelRefetch: false });
  };
  useScreenFocus(() => void reload());

  if (!access.approved)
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

  const { data } = dashboard;
  return (
    <Screen
      title="Overview"
      subtitle="Your listings, visit requests and bed availability"
      safeBottom={false}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void reload().finally(() => setRefreshing(false));
      }}
    >
      {!data ? (
        dashboard.isError ? (
          <>
            <ErrorState message={dashboard.error.message} onRetry={() => void reload()} />
            {notificationsStat}
          </>
        ) : (
          <>
            <Skeleton />
            {notificationsStat}
          </>
        )
      ) : (
        <>
          {dashboard.isError ? (
            <Badge label="Couldn’t refresh. Showing the last loaded information." tone="warning" />
          ) : null}
          {data.listing_counts.total === 0 ? (
            <>
              <EmptyState
                title="No listings yet"
                message="Create your first PG or hostel to start receiving visit requests."
              />
              <Button
                label="Create property"
                onPress={() => router.push('/owner/properties/new' as Href)}
              />
            </>
          ) : (
            <ListingCounts counts={data.listing_counts} />
          )}

          <Stat
            title="Pending visit requests"
            value={String(data.pending_visit_requests_count)}
            note={
              data.pending_visit_requests_count > 0
                ? 'Students are waiting for a confirmation or new time.'
                : 'No visit requests are waiting right now.'
            }
            action={
              <Button
                label="Review visits"
                variant="secondary"
                onPress={() => router.push('/owner/visits' as Href)}
              />
            }
          />
          {notificationsStat}
          <Stat
            title="Enquiries"
            value="Not available yet"
            note="Messages from students are not part of the app yet, so there is no count to show."
          />

          <Heading>Needs attention</Heading>
          <NeedsAttention
            items={data.needs_attention}
            staleThresholdDays={data.stale_threshold_days}
          />
        </>
      )}
    </Screen>
  );
}

function Stat({
  title,
  value,
  note,
  action,
}: {
  title: string;
  value: string;
  note: string;
  action?: ReactNode;
}) {
  return (
    <Card>
      <View accessible accessibilityLabel={`${title}: ${value}`}>
        <Body muted>{title}</Body>
        <Text style={styles.value}>{value}</Text>
      </View>
      <Body muted>{note}</Body>
      {action}
    </Card>
  );
}

function ListingCounts({ counts }: { counts: OwnerListingCounts }) {
  return (
    <Card>
      <View accessible accessibilityLabel={`Listings: ${counts.total}`}>
        <Body muted>Listings</Body>
        <Text style={styles.value}>{counts.total}</Text>
      </View>
      {STATUSES.map((status) => (
        <View
          key={status}
          accessible
          accessibilityLabel={`${statusLabel(status)}: ${counts[status]}`}
          style={styles.countRow}
        >
          <Body>{statusLabel(status)}</Body>
          <Body>{counts[status]}</Body>
        </View>
      ))}
    </Card>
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
  if (changes.length + stale.length + visits.length === 0)
    return (
      <Card>
        <Badge label="You’re all caught up" tone="success" />
        <Body muted>No requested changes, outdated bed counts or waiting visits.</Body>
      </Card>
    );
  // Each list is capped by the server, so its length is never shown as a total.
  const capped = [changes, stale, visits].some((list) => list.length >= ATTENTION_LIST_LIMIT);
  return (
    <>
      {changes.map((item) => (
        <AttentionCard key={`changes-${item.property_id}`} name={item.property_name}>
          <Badge label="Changes requested" tone="warning" />
          {item.review_notes ? <Body muted>{item.review_notes}</Body> : null}
          <Button
            label="Fix requested changes"
            accessibilityLabel={`Fix requested changes for ${item.property_name}`}
            onPress={() => router.push(`/owner/properties/${item.property_id}/edit` as Href)}
          />
        </AttentionCard>
      ))}
      {stale.map((item) => (
        <AttentionCard key={`stale-${item.property_id}`} name={item.property_name}>
          <Badge
            label={
              item.last_availability_update_at === null
                ? 'Availability has never been confirmed'
                : `Availability is more than ${staleThresholdDays} days old`
            }
            tone="warning"
          />
          <Button
            label="Update beds"
            accessibilityLabel={`Update beds for ${item.property_name}`}
            variant="secondary"
            onPress={() =>
              router.push(
                `/owner/availability?property=${encodeURIComponent(item.property_id)}` as Href,
              )
            }
          />
        </AttentionCard>
      ))}
      {visits.map((item) => (
        <AttentionCard key={`visits-${item.property_id}`} name={item.property_name}>
          <Badge
            label={`${item.pending_count} ${item.pending_count === 1 ? 'visit request' : 'visit requests'} waiting`}
            tone="info"
          />
          <Button
            label="Review visits"
            accessibilityLabel={`Review visit requests for ${item.property_name}`}
            variant="secondary"
            onPress={() => router.push('/owner/visits' as Href)}
          />
        </AttentionCard>
      ))}
      {capped ? (
        <Body muted>
          Only the first {ATTENTION_LIST_LIMIT} listings of each kind are shown. More may appear as
          you work through these.
        </Body>
      ) : null}
    </>
  );
}

function AttentionCard({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Card>
      <Text style={styles.name}>{name}</Text>
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  value: {
    fontFamily: t.fonts.heading,
    fontSize: 28,
    lineHeight: 38,
    color: t.colors.indigo,
  },
  countRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: t.spacing.sm,
  },
  name: { fontFamily: t.fonts.bold, fontSize: 18, lineHeight: 26, color: t.colors.indigo },
});
