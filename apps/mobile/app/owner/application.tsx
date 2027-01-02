import { useCallback, useState } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { ChevronLeft } from 'lucide-react-native';
import { LegalFooterLinks, legalRoute, SupportEmail } from '../../src/components/legal-document';
import { HostApplicationSection } from '../../src/components/host-application-section';
import {
  HostButton,
  HostCard,
  Notice,
  styles as shared,
} from '../../src/components/owner/host-application/parts';
import type { HostTone } from '../../src/components/owner/host-application/theme';
import { OwnerLockedHeader } from '../../src/components/owner/OwnerLockedHeader';
import { StyledPressable } from '../../src/components/styled-pressable';
import type { OwnerAccess } from '../../src/hooks/use-owner-access';
import { useOwnerLock } from '../../src/hooks/use-owner-lock';
import { tokens as t } from '../../src/theme';

const CANVAS_BG = '#f5f4fa';

export default function OwnerApplicationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, access } = useOwnerLock();
  const locked = state !== 'open';

  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light', true);
      if (!locked) return () => setStatusBarStyle('dark', true);
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        BackHandler.exitApp();
        return true;
      });
      return () => {
        subscription.remove();
        setStatusBarStyle('dark', true);
      };
    }, [locked]),
  );

  return (
    <View style={[styles.root, { paddingBottom: locked ? insets.bottom : 0 }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Solid Deep Navy curved hero bar — zero purple glow across Owner screens */}
        <View style={[styles.heroBar, { paddingTop: insets.top + 8 }]}>
          <OwnerLockedHeader
            variant="dark"
            leftAction={
              !locked ? (
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to Account"
                  onPress={() => router.back()}
                  style={styles.backTarget}
                  pressedStyle={styles.backPressed}
                >
                  <View style={styles.backCircle}>
                    <ChevronLeft size={20} color={t.colors.surface} accessible={false} />
                  </View>
                </StyledPressable>
              ) : undefined
            }
          />
        </View>
        <HostApplicationSection>
          {locked ? <ApprovalCheck access={access} /> : null}
          {locked ? (
            <HostCard style={styles.helpCard}>
              <Text accessibilityRole="header" style={shared.title}>
                Need help?
              </Text>
              <SupportEmail />
              <LegalFooterLinks onOpen={(id) => router.push(legalRoute(id))} />
            </HostCard>
          ) : null}
        </HostApplicationSection>
      </KeyboardAvoidingView>
    </View>
  );
}

/** Lets an Owner in as soon as an admin has approved them, without signing in again. */
function ApprovalCheck({ access }: { access: OwnerAccess }) {
  const queryClient = useQueryClient();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ message: string; tone: HostTone } | null>(null);

  const check = async () => {
    setChecking(true);
    setResult(null);
    try {
      // The form shows the reviewer's decision and feedback.
      void queryClient.invalidateQueries({
        queryKey: ['owner', 'host-application', access.ownerId],
      });
      // After a refusal, access returns only through its own check.
      if (access.refused) return access.retryAccess();
      const { data, isError } = await access.profileQuery.refetch();
      if (isError || !data)
        setResult({ message: 'We couldn’t check your status. Try again.', tone: 'error' });
      else if (data.account.owner_application_status === 'approved')
        AccessibilityInfo.announceForAccessibility('Your host application is approved.');
      else
        setResult({
          message: 'Not approved yet. The latest status is shown above.',
          tone: 'submitted',
        });
    } finally {
      setChecking(false);
    }
  };

  return (
    <View style={styles.check}>
      <HostButton
        label="Check approval status"
        variant="secondary"
        loading={checking || access.session.accessCheckPending}
        onPress={() => void check()}
      />
      {result ? (
        <Notice tone={result.tone}>{result.message}</Notice>
      ) : (
        <Text style={[shared.mutedSmall, styles.centered]}>
          You can list rooms as soon as your application is approved.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: CANVAS_BG },
  flex: { flex: 1 },
  heroBar: {
    backgroundColor: t.colors.navy,
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  backTarget: {
    minWidth: 40,
    minHeight: 40,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  backPressed: { opacity: 0.72 },
  backCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  helpCard: { marginTop: 8 },
  check: { gap: 8 },
  centered: { textAlign: 'center' },
});
