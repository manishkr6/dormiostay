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
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { LegalFooterLinks, legalRoute, SupportEmail } from '../../src/components/legal-document';
import { HostApplicationSection } from '../../src/components/host-application-section';
import {
  HostButton,
  HostCard,
  Notice,
  styles as shared,
} from '../../src/components/owner/host-application/parts';
import { host, type HostTone } from '../../src/components/owner/host-application/theme';
import { OwnerLockedHeader } from '../../src/components/owner/OwnerLockedHeader';
import type { OwnerAccess } from '../../src/hooks/use-owner-access';
import { useOwnerLock } from '../../src/hooks/use-owner-lock';
import { tokens as t } from '../../src/theme';

export default function OwnerApplicationScreen() {
  const router = useRouter();
  const { state, access } = useOwnerLock();
  const locked = state !== 'open';

  // Tabs send Android's Back to the Overview, which the lock would only send back here.
  useFocusEffect(
    useCallback(() => {
      if (!locked) return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        BackHandler.exitApp();
        return true;
      });
      return () => subscription.remove();
    }, [locked]),
  );

  return (
    <SafeAreaView
      edges={locked ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']}
      style={styles.safeArea}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
      >
        <View style={styles.topBar}>
          <OwnerLockedHeader />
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
    </SafeAreaView>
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
        variant="ghost"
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
  safeArea: { flex: 1, backgroundColor: t.colors.ivory },
  flex: { flex: 1 },
  topBar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: host.card,
    borderBottomWidth: 1,
    borderBottomColor: host.border,
  },
  helpCard: { marginTop: 8 },
  check: { gap: 4 },
  centered: { textAlign: 'center' },
});
