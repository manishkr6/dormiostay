import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { type Href, usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOwnerLock } from '../../hooks/use-owner-lock';
import { tokens as t } from '../../theme';
import { ErrorState } from '../ui';
import { OwnerLockedHeader } from './OwnerLockedHeader';

const APPLICATION = '/owner/application';

/** Policies, and the sign-in and recovery screens, which decide for themselves where to go. */
const EXEMPT = /^\/(legal\/[^/]+|auth\/(login|verify-email|forgot-password|reset-password))$/;

/**
 * Holds an Owner on the host application until it is approved, over every screen of the app. The
 * navigator stays mounted underneath; a cover hides it while approval is unknown or while the
 * Owner is being taken back, so nothing else is ever shown or announced.
 */
export function OwnerOnboardingGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { state, access } = useOwnerLock();
  const exempt = EXEMPT.test(pathname);
  const strayed = state === 'locked' && !exempt && pathname !== APPLICATION;

  useEffect(() => {
    if (!strayed) return;
    // Leave nothing behind that Back or a swipe could return to.
    if (router.canDismiss()) router.dismissAll();
    router.replace(APPLICATION as Href);
  }, [router, strayed, pathname]);

  const covered = strayed || (!exempt && (state === 'loading' || state === 'error'));
  return (
    <View style={styles.fill}>
      <View
        style={styles.fill}
        pointerEvents={covered ? 'none' : 'auto'}
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {covered ? (
        <View style={[StyleSheet.absoluteFill, styles.cover]} testID="owner-lock-cover">
          {state === 'error' ? (
            <LockError
              onRetry={() =>
                access.refused ? access.retryAccess() : void access.profileQuery.refetch()
              }
            />
          ) : (
            <View style={styles.centered}>
              <ActivityIndicator
                accessibilityLabel="Checking your host approval"
                color={t.colors.violet}
              />
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

function LockError({ onRetry }: { onRetry: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      contentContainerStyle={{
        gap: t.spacing.lg,
        padding: t.spacing.lg,
        paddingTop: insets.top + t.spacing.lg,
        paddingBottom: insets.bottom + t.spacing.lg,
      }}
    >
      <OwnerLockedHeader />
      <ErrorState
        message="We couldn’t check your host approval. Check your connection and try again."
        onRetry={onRetry}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  cover: { backgroundColor: t.colors.ivory },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
