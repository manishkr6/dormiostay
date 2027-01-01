import { useSyncExternalStore, type ReactNode, type Ref } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  type ScrollViewProps,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { onlineManager } from '@tanstack/react-query';
import { requestTracker } from '../lib/request-state';
import { Badge, Heading, Body } from './ui';
import { tokens as t } from '../theme';
/** Why a screen may be waiting: no connection, or a server that is still starting. */
export function ConnectionBadges() {
  const online = useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );
  const requests = useSyncExternalStore(requestTracker.subscribe, requestTracker.getSnapshot);
  return (
    <>
      {!online && <Badge label="You’re offline. Previews still work." tone="warning" />}
      {requests.slow > 0 && (
        <Badge label="Waking things up… this can take up to a minute." tone="info" />
      )}
    </>
  );
}

export function Screen({
  title,
  subtitle,
  children,
  onRefresh,
  refreshing = false,
  safeBottom = true,
  bleedTop = false,
  noPadding = false,
  initialScrollY = 0,
  scrollRef,
  onScroll,
  backgroundColor = t.colors.ivory,
}: {
  title?: string;
  subtitle?: string;
  children?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  safeBottom?: boolean;
  bleedTop?: boolean;
  noPadding?: boolean;
  initialScrollY?: number;
  scrollRef?: Ref<ScrollView>;
  onScroll?: NonNullable<ScrollViewProps['onScroll']>;
  backgroundColor?: string;
}) {
  const { fontScale } = useWindowDimensions();
  return (
    <SafeAreaView
      edges={
        bleedTop
          ? safeBottom
            ? ['left', 'right', 'bottom']
            : ['left', 'right']
          : safeBottom
            ? ['top', 'left', 'right', 'bottom']
            : ['top', 'left', 'right']
      }
      style={{ flex: 1, backgroundColor }}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
      >
        <ScrollView
          {...(scrollRef ? { ref: scrollRef } : {})}
          {...(onScroll ? { onScroll, scrollEventThrottle: 32 } : {})}
          contentOffset={initialScrollY > 0 ? { x: 0, y: initialScrollY } : undefined}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          {...(onRefresh
            ? {
                refreshControl: (
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    tintColor={t.colors.violet}
                  />
                ),
              }
            : {})}
          contentContainerStyle={{
            padding: noPadding ? 0 : 16,
            paddingBottom: safeBottom ? 24 : noPadding ? 0 : 16,
            gap: noPadding ? 0 : 16,
            width: '100%',
            maxWidth: 720,
            alignSelf: 'center',
          }}
        >
          <ConnectionBadges />
          {title && (
            <View key={fontScale} style={{ gap: 4, width: '100%' }}>
              <Heading>{title}</Heading>
              {subtitle && <Body muted>{subtitle}</Body>}
            </View>
          )}
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
