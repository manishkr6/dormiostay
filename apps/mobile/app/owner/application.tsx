import { useCallback, useState } from 'react';
import { AccessibilityInfo, BackHandler } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { LegalFooterLinks, legalRoute, SupportEmail } from '../../src/components/legal-document';
import { HostApplicationSection } from '../../src/components/host-application-section';
import { OwnerLockedHeader } from '../../src/components/owner/OwnerLockedHeader';
import { Screen } from '../../src/components/screen';
import { Badge, Body, Button, Card, Heading } from '../../src/components/ui';
import type { OwnerAccess } from '../../src/hooks/use-owner-access';
import { useOwnerLock } from '../../src/hooks/use-owner-lock';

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
    <Screen safeBottom={locked}>
      {locked ? <OwnerLockedHeader /> : null}
      <Heading>Host Application</Heading>
      <Body muted>Submit verification details and private documents</Body>
      {locked ? <ApprovalCheck access={access} /> : null}
      <HostApplicationSection />
      {locked ? (
        <Card>
          <Heading>Need help?</Heading>
          <SupportEmail />
          <LegalFooterLinks onOpen={(id) => router.push(legalRoute(id))} />
        </Card>
      ) : null}
    </Screen>
  );
}

/** Lets an Owner in as soon as an admin has approved them, without signing in again. */
function ApprovalCheck({ access }: { access: OwnerAccess }) {
  const queryClient = useQueryClient();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);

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
        setResult({ message: 'Not approved yet. The latest status is shown below.', tone: 'info' });
    } finally {
      setChecking(false);
    }
  };

  return (
    <Card accessibilityLiveRegion="polite">
      <Body>The rest of DormioStay opens once we approve your host application.</Body>
      {result ? <Badge label={result.message} tone={result.tone} /> : null}
      <Button
        label="Check approval status"
        variant="secondary"
        loading={checking || access.session.accessCheckPending}
        onPress={() => void check()}
      />
    </Card>
  );
}
