import { useState, type ReactNode } from 'react';
import { type Href, useRouter } from 'expo-router';
import type { OwnerAccess } from '../../hooks/use-owner-access';
import { Screen } from '../screen';
import { Badge, Body, Button, Card, Skeleton } from '../ui';

/** The shared refused state: the reason, the running check, and an explicit way to recover. */
export function OwnerRefusal({ access }: { access: OwnerAccess }) {
  const router = useRouter();
  const { refusedMessage, refusedCode, accessCheckPending } = access.session;
  if (refusedMessage === null) return null;
  return (
    <Card accessibilityLiveRegion="polite">
      <Badge label={refusedMessage} tone="error" />
      <Body muted>
        Your listings stay hidden until we can confirm your access. Nothing has been deleted.
      </Body>
      <Button
        label={accessCheckPending ? 'Checking access…' : 'Check access again'}
        loading={accessCheckPending}
        onPress={access.retryAccess}
      />
      {refusedCode === 'OWNER_NOT_APPROVED' ? (
        <Button
          label="Open Owner application"
          variant="secondary"
          onPress={() => router.push('/owner/application' as Href)}
        />
      ) : null}
    </Card>
  );
}

/**
 * The screen shown instead of private content until the Owner is approved and access is in force.
 */
export function OwnerAccessNotice({
  access,
  title,
  approvalMessage,
  footer,
}: {
  access: OwnerAccess;
  title: string;
  approvalMessage: string;
  footer?: ReactNode;
}) {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const { profileQuery } = access;

  if (access.refused)
    return (
      <Screen title={title} subtitle="Access restricted" safeBottom={false}>
        <OwnerRefusal access={access} />
        {footer}
      </Screen>
    );

  if (profileQuery.isError && !profileQuery.data)
    return (
      <Screen title={title} subtitle="Could not verify owner status" safeBottom={false}>
        <Badge label={profileQuery.error.message} tone="error" />
        <Button
          label="Retry"
          loading={profileQuery.isFetching}
          onPress={() => void profileQuery.refetch()}
        />
        {footer}
      </Screen>
    );

  if (!profileQuery.data)
    return (
      <Screen title={title} subtitle="Checking owner approval" safeBottom={false}>
        <Skeleton />
        {footer}
      </Screen>
    );

  return (
    <Screen
      title={title}
      subtitle="Owner approval required"
      safeBottom={false}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void profileQuery.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Card>
        <Badge label={approvalMessage} tone="warning" />
        <Button
          label="Open Owner application"
          onPress={() => router.push('/owner/application' as Href)}
        />
      </Card>
      {footer}
    </Screen>
  );
}
