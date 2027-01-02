import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { type Href, useNavigation, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowRight,
  Bell,
  Building2,
  CalendarCheck,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronLeft,
  Flag,
  Home,
  Sparkles,
} from 'lucide-react-native';
import { useScreenFocus } from '../../hooks/use-screen-focus';
import {
  mapNotificationLinkForRole,
  type InboxRole,
  type NotificationItem,
} from '../../lib/notifications-api';
import { useNotifications } from '../../providers/notifications-context';
import { tokens as t } from '../../theme';
import { Screen } from '../screen';
import { StyledPressable } from '../styled-pressable';
import { SegmentedTabs, TenantEmptyState } from '../tenant-ui';
import { Badge, Body, Button, Card, EmptyState, ErrorState, Skeleton, Tabs } from '../ui';

const CANVAS_BG = '#f6f6fb';

interface AlertVisual {
  icon: React.ReactNode;
  bg: string;
  tag: { label: string; bg: string; fg: string };
}

function notificationActionLabel(destination: string): string {
  const pathOnly = destination.split('?')[0]?.split('#')[0] ?? destination;
  if (pathOnly.startsWith('/properties/')) return 'View stay';
  switch (pathOnly) {
    case '/tenant/visits':
      return 'View visit';
    case '/tenant/saved':
      return 'View saved';
    case '/tenant/reports':
      return 'View reports';
    case '/tenant/profile':
      return 'View profile';
    case '/tenant/notifications':
      return 'View alerts';
    case '/tenant':
      return 'Go to Home';
    case '/':
    case '/search':
      return 'Explore stays';
    case '/help':
      return 'Help & guides';
    case '/owner/visits':
      return 'View visits';
    case '/owner/properties':
      return 'View listings';
    case '/owner/reports':
      return 'View reports';
    case '/owner/application':
      return 'View application';
    case '/owner/availability':
      return 'Check availability';
    default:
      return 'Open';
  }
}

function notificationVisual(item: NotificationItem): AlertVisual {
  const key = `${item.type ?? ''} ${item.title}`.toLowerCase();
  if (key.includes('confirm') || key.includes('accept') || key.includes('approved')) {
    return {
      icon: <CalendarCheck size={17} color={t.colors.surface} accessible={false} />,
      bg: t.colors.verifiedGreen,
      tag: { label: 'CONFIRMED', bg: t.colors.verifiedBg, fg: t.colors.successText },
    };
  }
  if (key.includes('reschedule') || key.includes('pending') || key.includes('visit')) {
    return {
      icon: <CalendarClock size={17} color={t.colors.surface} accessible={false} />,
      bg: '#d97706',
      tag: { label: 'VISIT', bg: t.colors.warningBg, fg: t.colors.warningText },
    };
  }
  if (key.includes('report')) {
    return {
      icon: <Flag size={16} color={t.colors.surface} accessible={false} />,
      bg: t.colors.error,
      tag: { label: 'SAFETY', bg: t.colors.errorBg, fg: t.colors.errorText },
    };
  }
  if (key.includes('reject') || key.includes('cancel')) {
    return {
      icon: <Flag size={16} color={t.colors.surface} accessible={false} />,
      bg: t.colors.error,
      tag: {
        label: key.includes('cancel') ? 'CANCELLED' : 'DECLINED',
        bg: t.colors.errorBg,
        fg: t.colors.errorText,
      },
    };
  }
  if (key.includes('welcome') || key.includes('system')) {
    return {
      icon: <Sparkles size={17} color={t.colors.violet} accessible={false} />,
      bg: t.colors.lavender,
      tag: { label: 'WELCOME', bg: t.colors.pastelPurple, fg: t.colors.violetPressed },
    };
  }
  return {
    icon: <Bell size={17} color={t.colors.violet} accessible={false} />,
    bg: t.colors.lavender,
    tag: { label: 'UPDATE', bg: t.colors.pastelPurple, fg: t.colors.violetPressed },
  };
}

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
  /** Opt-in Tenant or Owner look. Default stays untouched for callers that expect it. */
  variant?: 'default' | 'tenant' | 'owner';
}

const FILTERS = ['All', 'Unread'] as const;

export function NotificationInbox({
  role,
  title = 'Notifications',
  subtitle = 'Updates on your visits, applications, and listings',
  safeBottom = false,
  variant = 'default',
}: NotificationInboxProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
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

  const tenant = variant === 'tenant';
  const owner = variant === 'owner';

  useEffect(() => {
    if (!owner) return undefined;
    setStatusBarStyle('light', true);
    const onFocus = () => setStatusBarStyle('light', true);
    const onBlur = () => setStatusBarStyle('dark', true);
    const unsubFocus = navigation.addListener('focus', onFocus);
    const unsubBlur = navigation.addListener('blur', onBlur);
    return () => {
      unsubFocus();
      unsubBlur();
      setStatusBarStyle('dark', true);
    };
  }, [navigation, owner]);

  const filterValue = unreadOnly ? 'Unread' : 'All';
  // Empty copy is a claim about the server, so it needs a loaded page for the selected filter.
  const pageLoaded = loadedUnreadOnly === unreadOnly;
  const markAllDisabled = unreadCount === null || unreadCount === 0 || isMarkingAll || isLoading;

  const emptyTitle = unreadOnly ? 'No unread notifications' : 'No notifications yet';
  const emptyMessage = unreadOnly
    ? 'You have read all of your notifications.'
    : 'Updates about your visits, listings, and account will appear here.';

  if (tenant || owner) {
    const showUnreadPill = unreadCount !== null && unreadCount > 0;
    const unreadItems = items.filter((item) => item.read_at === null);
    const readItems = items.filter((item) => item.read_at !== null);

    const renderAlertCard = (item: NotificationItem) => {
      const isUnread = item.read_at === null;
      const isPending = pendingIds.includes(item.id);
      const safeDestination = mapNotificationLinkForRole(item.link, role);
      const actionLabel = safeDestination ? notificationActionLabel(safeDestination) : null;
      const visual = notificationVisual(item);
      const hasProperty = item.property_name !== null;
      const hasBottomRow = hasProperty || safeDestination !== null || isUnread;
      const openItem = () => {
        if (!safeDestination) return;
        if (isUnread && !isPending) {
          void markRead(item.id);
        }
        router.push(safeDestination as Href);
      };

      return (
        <View
          key={item.id}
          testID={isUnread ? 'alert-card-unread' : 'alert-card-read'}
          style={[styles.alertCard, isUnread && styles.alertCardUnread]}
        >
          <View style={styles.alertRow}>
            <View style={[styles.alertIconCircle, { backgroundColor: visual.bg }]}>
              {visual.icon}
            </View>

            <View style={styles.alertContent}>
              {/* Compact meta row: tag on left, unread dot + timestamp on right */}
              <View style={styles.alertMetaRow}>
                <View style={[styles.alertTag, { backgroundColor: visual.tag.bg }]}>
                  <Text style={[styles.alertTagText, { color: visual.tag.fg }]}>
                    {visual.tag.label}
                  </Text>
                </View>

                <View style={styles.alertTimeWrap}>
                  {isUnread ? (
                    <View
                      testID="unread-accent"
                      accessibilityLabel="Unread"
                      style={styles.unreadDot}
                    />
                  ) : null}
                  <Text style={styles.alertTime}>{formatTimestamp(item.created_at)}</Text>
                </View>
              </View>

              {/* Full-width title so it wraps naturally in 1–2 lines */}
              <Text style={styles.alertTitle}>{item.title}</Text>

              <Text style={styles.alertBody}>{item.body}</Text>

              {/* Inline bottom row: property name + destination pill + quick mark-read check */}
              {hasBottomRow ? (
                <View
                  style={[
                    styles.alertBottomRow,
                    hasProperty ? styles.alertBottomSpaceBetween : null,
                  ]}
                >
                  {hasProperty ? (
                    <View style={styles.alertPropertyRow}>
                      <Building2 size={12} color={t.colors.violetPressed} accessible={false} />
                      <Text style={styles.alertPropertyText} numberOfLines={1}>
                        {item.property_name}
                      </Text>
                    </View>
                  ) : null}

                  {safeDestination || isUnread ? (
                    <View style={styles.alertActions}>
                      {safeDestination && actionLabel ? (
                        <StyledPressable
                          accessibilityRole="button"
                          accessibilityLabel={`${actionLabel}: ${item.title}`}
                          onPress={openItem}
                          style={[
                            styles.alertOpenPill,
                            isUnread ? styles.alertOpenPillSolid : styles.alertOpenPillSoft,
                          ]}
                          pressedStyle={
                            isUnread
                              ? styles.alertOpenPillSolidPressed
                              : styles.alertOpenPillSoftPressed
                          }
                        >
                          <Text
                            style={[
                              styles.alertOpenText,
                              isUnread ? styles.alertOpenTextSolid : styles.alertOpenTextSoft,
                            ]}
                          >
                            {actionLabel}
                          </Text>
                          <ArrowRight
                            size={13}
                            color={isUnread ? t.colors.surface : t.colors.violetPressed}
                            accessible={false}
                          />
                        </StyledPressable>
                      ) : null}
                      {isUnread ? (
                        <StyledPressable
                          accessibilityRole="button"
                          accessibilityLabel={`Mark ${item.title} as read`}
                          accessibilityState={{
                            disabled: isPending || isMarkingAll,
                            busy: isPending,
                          }}
                          disabled={isPending || isMarkingAll}
                          onPress={() => void markRead(item.id)}
                          style={[
                            styles.alertMarkCircle,
                            (isPending || isMarkingAll) && styles.markAllDisabled,
                          ]}
                          pressedStyle={styles.alertMarkCirclePressed}
                        >
                          {isPending ? (
                            <ActivityIndicator size="small" color={t.colors.violet} />
                          ) : (
                            <Check size={15} color={t.colors.navy} accessible={false} />
                          )}
                        </StyledPressable>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>
        </View>
      );
    };

    const listBody = (
      <>
        {total > items.length ? (
          <Text style={[styles.capText, styles.tenantCapText]}>
            Showing latest {items.length} of {total} notifications
          </Text>
        ) : null}

        {items.length === 0 && (isLoading || (!pageLoaded && !error)) ? (
          <Skeleton />
        ) : error && items.length === 0 ? (
          <ErrorState message={error} onRetry={() => void refresh()} />
        ) : (
          <>
            {error ? <Badge label={error} tone="warning" /> : null}
            {items.length === 0 ? (
              <TenantEmptyState
                icon={<Bell size={26} color={t.colors.violet} accessible={false} />}
                title={emptyTitle}
                message={emptyMessage}
              />
            ) : (
              <View style={styles.alertSections}>
                {unreadItems.length > 0 ? (
                  <View style={styles.alertSection}>
                    <Text style={styles.alertSectionLabel}>{`NEW · ${unreadItems.length}`}</Text>
                    <View style={styles.alertCardList}>{unreadItems.map(renderAlertCard)}</View>
                  </View>
                ) : null}

                {!unreadOnly && readItems.length > 0 ? (
                  <View style={styles.alertSection}>
                    <Text style={styles.alertSectionLabel}>EARLIER</Text>
                    <View style={styles.alertCardList}>{readItems.map(renderAlertCard)}</View>
                  </View>
                ) : null}
              </View>
            )}
          </>
        )}
      </>
    );

    if (owner) {
      return (
        <View style={styles.ownerRoot}>
          <ScrollView
            style={styles.ownerScroll}
            contentContainerStyle={styles.ownerScrollContent}
            refreshControl={
              <RefreshControl
                refreshing={isRefreshing}
                onRefresh={() => void refresh()}
                tintColor={t.colors.surface}
              />
            }
          >
            {/* Solid Deep Navy curved hero — zero purple glow across Owner screens */}
            <View style={[styles.ownerHero, { paddingTop: insets.top + 8 }]}>
              <View style={styles.ownerNavRow}>
                <View style={styles.ownerNavLeft}>
                  <StyledPressable
                    accessibilityRole="button"
                    accessibilityLabel="Back"
                    onPress={() => router.back()}
                    style={styles.ownerCircleBtn}
                    pressedStyle={styles.ownerCirclePressed}
                  >
                    <ChevronLeft size={20} color={t.colors.surface} accessible={false} />
                  </StyledPressable>
                </View>

                <View style={styles.ownerNavRight}>
                  <StyledPressable
                    accessibilityRole="button"
                    accessibilityLabel="Explore stays"
                    onPress={() => router.push('/')}
                    style={styles.ownerCircleBtn}
                    pressedStyle={styles.ownerCirclePressed}
                  >
                    <Home size={18} color={t.colors.surface} accessible={false} />
                  </StyledPressable>
                </View>
              </View>

              <View style={styles.ownerHeroTitleRow}>
                <View style={styles.ownerTitleCol}>
                  <View style={styles.tenantTitleRow}>
                    <Text accessibilityRole="header" style={styles.ownerHeroTitle}>
                      {title}
                    </Text>
                    {showUnreadPill ? (
                      <View testID="alerts-unread-badge" style={styles.tenantUnreadCircle}>
                        <Text style={styles.tenantUnreadCircleText}>
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.ownerHeroSubtitle}>{subtitle}</Text>
                </View>

                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel={isMarkingAll ? 'Marking…' : 'Mark all as read'}
                  accessibilityState={{ disabled: markAllDisabled, busy: isMarkingAll }}
                  disabled={markAllDisabled}
                  onPress={() => void markAllRead()}
                  style={[styles.ownerMarkAllPill, markAllDisabled && styles.markAllDisabled]}
                  pressedStyle={styles.ownerCirclePressed}
                >
                  {isMarkingAll ? (
                    <ActivityIndicator size="small" color={t.colors.surface} />
                  ) : (
                    <CheckCheck size={14} color={t.colors.surface} accessible={false} />
                  )}
                  <Text style={styles.ownerMarkAllText}>
                    {isMarkingAll ? 'Marking…' : 'Mark all as read'}
                  </Text>
                </StyledPressable>
              </View>
            </View>

            <View style={styles.ownerBody}>
              <View style={styles.ownerSegmentOverlap}>
                <SegmentedTabs
                  options={FILTERS}
                  value={filterValue}
                  onChange={(next) => setUnreadOnly(next === 'Unread')}
                />
              </View>
              {listBody}
            </View>
          </ScrollView>
        </View>
      );
    }

    return (
      <Screen
        backgroundColor={CANVAS_BG}
        safeBottom={false}
        noPadding
        refreshing={isRefreshing}
        onRefresh={() => void refresh()}
      >
        <View style={styles.tenantInner}>
          {/* Compact light header: title + bright unread count circle + soft lavender Mark all pill */}
          <View style={styles.tenantHeaderRow}>
            <View style={styles.tenantTitleRow}>
              <Text accessibilityRole="header" style={styles.tenantPageTitle}>
                {title}
              </Text>
              {showUnreadPill ? (
                <View testID="alerts-unread-badge" style={styles.tenantUnreadCircle}>
                  <Text style={styles.tenantUnreadCircleText}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </Text>
                </View>
              ) : null}
            </View>

            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel={isMarkingAll ? 'Marking…' : 'Mark all as read'}
              accessibilityState={{ disabled: markAllDisabled, busy: isMarkingAll }}
              disabled={markAllDisabled}
              onPress={() => void markAllRead()}
              style={[styles.markAllPill, markAllDisabled && styles.markAllDisabled]}
              pressedStyle={styles.markAllPressed}
            >
              {isMarkingAll ? (
                <ActivityIndicator size="small" color={t.colors.violet} />
              ) : (
                <CheckCheck
                  size={15}
                  color={markAllDisabled ? t.colors.slate : t.colors.violetPressed}
                  accessible={false}
                />
              )}
              <Text style={[styles.markAllText, markAllDisabled && styles.markAllTextDisabled]}>
                {isMarkingAll ? 'Marking…' : 'Mark all as read'}
              </Text>
            </StyledPressable>
          </View>

          <SegmentedTabs
            options={FILTERS}
            value={filterValue}
            onChange={(next) => setUnreadOnly(next === 'Unread')}
          />

          {listBody}
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      backgroundColor={t.colors.ivory}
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
            <EmptyState title={emptyTitle} message={emptyMessage} />
          ) : (
            items.map((item) => {
              const isUnread = item.read_at === null;
              const isPending = pendingIds.includes(item.id);
              const safeDestination = mapNotificationLinkForRole(item.link, role);

              return (
                <Card key={item.id}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.itemTitle}>{item.title}</Text>
                    {!isUnread ? null : <Badge label="Unread" tone="info" />}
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
  tenantInner: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 14,
  },
  tenantHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 2,
  },
  tenantTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tenantPageTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 27,
    lineHeight: 33,
    color: t.colors.navy,
    letterSpacing: -0.4,
  },
  tenantUnreadCircle: {
    minWidth: 26,
    height: 26,
    paddingHorizontal: 7,
    borderRadius: 13,
    backgroundColor: t.colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tenantUnreadCircleText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 16,
    color: t.colors.surface,
  },
  tenantCapText: {
    paddingHorizontal: 2,
  },
  markAllPill: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
  },
  markAllDisabled: {
    opacity: 0.45,
  },
  markAllPressed: {
    backgroundColor: '#ddd6fe',
  },
  markAllText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 16,
    color: t.colors.violetPressed,
  },
  markAllTextDisabled: {
    color: t.colors.slate,
  },
  alertSections: {
    gap: 14,
  },
  alertSection: {
    gap: 8,
  },
  alertSectionLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: 0.8,
    color: t.colors.slate,
    paddingHorizontal: 4,
  },
  alertCardList: {
    gap: 10,
  },
  alertCard: {
    backgroundColor: t.colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e9e7f2',
    paddingHorizontal: 12,
    paddingVertical: 11,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  alertCardUnread: {
    borderColor: '#dfd8f7',
    shadowOpacity: 0.08,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  alertIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  alertContent: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  alertMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  alertTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: t.radius.full,
  },
  alertTagText: {
    fontFamily: t.fonts.bold,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.45,
  },
  alertTimeWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: t.colors.violet,
  },
  alertTime: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.slate,
  },
  alertTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 19,
    color: t.colors.navy,
  },
  alertBody: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: '#475569',
  },
  alertBottomRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  alertBottomSpaceBetween: {
    justifyContent: 'space-between',
  },
  alertPropertyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '58%',
  },
  alertPropertyText: {
    fontFamily: t.fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.violetPressed,
    flexShrink: 1,
  },
  alertActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0,
  },
  alertOpenPill: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: t.radius.full,
  },
  alertOpenPillSolid: {
    backgroundColor: t.colors.violet,
  },
  alertOpenPillSolidPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  alertOpenPillSoft: {
    backgroundColor: t.colors.lavender,
  },
  alertOpenPillSoftPressed: {
    backgroundColor: '#ddd6fe',
  },
  alertOpenText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 16,
  },
  alertOpenTextSolid: {
    color: t.colors.surface,
  },
  alertOpenTextSoft: {
    color: t.colors.violetPressed,
  },
  alertMarkCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertMarkCirclePressed: {
    backgroundColor: '#e2e8f0',
  },
  ownerRoot: {
    flex: 1,
    backgroundColor: CANVAS_BG,
  },
  ownerScroll: {
    flex: 1,
    backgroundColor: CANVAS_BG,
  },
  ownerScrollContent: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingBottom: 28,
  },
  ownerHero: {
    backgroundColor: t.colors.navy,
    paddingHorizontal: 14,
    paddingBottom: 38,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    gap: 14,
  },
  ownerNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  ownerNavLeft: { flexDirection: 'row', alignItems: 'center' },
  ownerNavRight: { flexDirection: 'row', alignItems: 'center' },
  ownerCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownerCirclePressed: { opacity: 0.75 },
  ownerHeroTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 2,
  },
  ownerTitleCol: { flex: 1, minWidth: 160, gap: 3 },
  ownerHeroTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 26,
    lineHeight: 32,
    color: t.colors.surface,
    letterSpacing: -0.3,
  },
  ownerHeroSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: 'rgba(224, 215, 255, 0.88)',
  },
  ownerMarkAllPill: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.26)',
  },
  ownerMarkAllText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.surface,
  },
  ownerBody: {
    paddingHorizontal: 12,
    gap: 14,
  },
  ownerSegmentOverlap: {
    marginTop: -22,
  },
});
