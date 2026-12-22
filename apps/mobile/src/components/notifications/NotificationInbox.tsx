import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { type Href, useRouter } from 'expo-router';
import { useScreenFocus } from '../../hooks/use-screen-focus';
import { mapNotificationLinkForRole, type InboxRole } from '../../lib/notifications-api';
import { useNotifications } from '../../providers/notifications-context';
import { tokens as t } from '../../theme';
import { Screen } from '../screen';
import { Badge, Body, Button, Card, EmptyState, ErrorState, Skeleton, Tabs } from '../ui';

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export interface NotificationInboxProps {
  role: InboxRole;
  title?: string;
  subtitle?: string;
  safeBottom?: boolean;
}

export function NotificationInbox({
  role,
  title = 'Notifications',
  subtitle = 'Updates on your visits, applications, and listings',
  safeBottom = false,
}: NotificationInboxProps) {
  const router = useRouter();
  const {
    items,
    total,
    unreadCount,
    isLoading,
    isRefreshing,
    error,
    unreadOnly,
    loadedUnreadOnly,
    setUnreadOnly,
    pendingIds,
    isMarkingAll,
    refresh,
    markRead,
    markAllRead,
  } = useNotifications();

  useScreenFocus(() => {
    void refresh();
  });

  const filterValue = unreadOnly ? 'Unread' : 'All';
  // Empty copy is a claim about the server, so it needs a loaded page for the selected filter.
  const pageLoaded = loadedUnreadOnly === unreadOnly;
  const markAllDisabled = unreadCount === null || unreadCount === 0 || isMarkingAll || isLoading;

  return (
    <Screen
      title={title}
      subtitle={subtitle}
      safeBottom={safeBottom}
      refreshing={isRefreshing}
      onRefresh={() => void refresh()}
    >
      <View style={styles.toolbar}>
        <Tabs
          options={['All', 'Unread']}
          value={filterValue}
          onChange={(next) => setUnreadOnly(next === 'Unread')}
        />
        <Button
          label={isMarkingAll ? 'Marking…' : 'Mark all as read'}
          variant="secondary"
          disabled={markAllDisabled}
          loading={isMarkingAll}
          onPress={() => void markAllRead()}
        />
      </View>

      {items.length === 0 && (isLoading || (!pageLoaded && !error)) ? (
        <Skeleton />
      ) : error && items.length === 0 ? (
        <ErrorState message={error} onRetry={() => void refresh()} />
      ) : (
        <>
          {error ? <Badge label={error} tone="warning" /> : null}
          {total > items.length ? (
            <Text style={styles.capText}>
              Showing latest {items.length} of {total} notifications
            </Text>
          ) : null}
          {items.length === 0 ? (
            <EmptyState
              title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
              message={
                unreadOnly
                  ? 'You have read all of your notifications.'
                  : 'Updates about your visits, listings, and account will appear here.'
              }
            />
          ) : (
            items.map((item) => {
              const isUnread = item.read_at === null;
              const isPending = pendingIds.includes(item.id);
              const safeDestination = mapNotificationLinkForRole(item.link, role);

              return (
                <Card key={item.id}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.itemTitle}>{item.title}</Text>
                    {isUnread ? <Badge label="Unread" tone="info" /> : null}
                  </View>

                  <Body>{item.body}</Body>

                  {item.property_name !== null ? (
                    <Text style={styles.metaText}>{item.property_name}</Text>
                  ) : null}

                  <Text style={styles.timestampText}>{formatTimestamp(item.created_at)}</Text>

                  <View style={styles.actionsRow}>
                    {safeDestination ? (
                      <Button
                        label="Open"
                        accessibilityLabel={`Open ${item.title}`}
                        variant="secondary"
                        onPress={() => {
                          if (isUnread && !isPending) {
                            void markRead(item.id);
                          }
                          router.push(safeDestination as Href);
                        }}
                      />
                    ) : null}
                    {isUnread ? (
                      <Button
                        label={isPending ? 'Marking…' : 'Mark read'}
                        accessibilityLabel={`Mark ${item.title} as read`}
                        variant="ghost"
                        disabled={isPending || isMarkingAll}
                        loading={isPending}
                        onPress={() => void markRead(item.id)}
                      />
                    ) : null}
                  </View>
                </Card>
              );
            })
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    gap: t.spacing.sm,
  },
  capText: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing.sm,
    flexWrap: 'wrap',
  },
  itemTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 24,
    color: t.colors.indigo,
    flex: 1,
    flexShrink: 1,
  },
  metaText: {
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.indigo,
  },
  timestampText: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.slate,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing.sm,
  },
});
