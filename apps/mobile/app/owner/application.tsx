import { useCallback, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { Lock } from 'lucide-react-native';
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
import { Screen } from '../../src/components/screen';
import type { OwnerAccess } from '../../src/hooks/use-owner-access';
import { useOwnerLock } from '../../src/hooks/use-owner-lock';
import { tokens as t } from '../../src/theme';

export default function OwnerApplicationScreen() {
  const router = useRouter();
  const { state, access } = useOwnerLock();
  const locked = state !== 'open';
  const scroll = useRef<ScrollView>(null);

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
    <Screen safeBottom={locked} scrollRef={scroll}>
      {locked ? <OwnerLockedHeader /> : null}
      <View style={styles.hero}>
        {locked ? (
          <View style={styles.eyebrow}>
            <Lock size={13} color={host.indigo} accessible={false} />
            <Text style={styles.eyebrowText}>Owner onboarding · Locked view</Text>
          </View>
        ) : null}
        <Text accessibilityRole="header" style={styles.heading}>
          Host verification application
        </Text>
        <Text style={styles.subtitle}>
          Add your contact details and at least one verification document to submit.
        </Text>
      </View>
      <HostApplicationSection onScrollTo={(y) => scroll.current?.scrollTo({ y, animated: true })}>
        {locked ? <ApprovalCheck access={access} /> : null}
      </HostApplicationSection>
      {locked ? (
        <HostCard>
          <Text accessibilityRole="header" style={shared.title}>
            Need help?
          </Text>
          <SupportEmail />
          <LegalFooterLinks onOpen={(id) => router.push(legalRoute(id))} />
        </HostCard>
      ) : null}
    </Screen>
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
  hero: { gap: 8 },
  eyebrow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: host.lavenderStrong,
    borderRadius: 999,
    backgroundColor: host.lavender,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  eyebrowText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 18,
    color: host.indigo,
    flexShrink: 1,
  },
  heading: { fontFamily: t.fonts.heading, fontSize: 28, lineHeight: 36, color: host.heading },
  subtitle: { fontFamily: t.fonts.body, fontSize: 15, lineHeight: 22, color: host.muted },
  check: { gap: 4 },
  centered: { textAlign: 'center' },
});
