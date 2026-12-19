import React from 'react';
import { StyleSheet, View } from 'react-native';
import { type Href, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Screen } from '../../../src/components/screen';
import { Badge, Body, Button, Card, EmptyState, Skeleton } from '../../../src/components/ui';
import { ApiError } from '../../../src/lib/api-client';
import {
  formatRupees,
  isPropertyEditable,
  listOwnerProperties,
  ownerPropertyQueryKeys,
  statusLabel,
  type PropertyStatus,
} from '../../../src/lib/owner-properties-api';
import {
  getWizardSessionState,
  isAccountWideDenial,
  isOperationOwned,
  setWizardRefused,
  useWizardSession,
} from '../../../src/lib/owner-wizard-session';
import { getMyProfileApi } from '../../../src/lib/profile-api';
import { useAuth } from '../../../src/providers/auth-context';
import { tokens as t } from '../../../src/theme';

function statusTone(status: PropertyStatus): 'success' | 'warning' | 'error' | 'info' {
  switch (status) {
    case 'approved':
      return 'success';
    case 'changes_requested':
    case 'pending_review':
      return 'warning';
    case 'rejected':
    case 'suspended':
      return 'error';
    case 'draft':
    case 'archived':
      return 'info';
  }
}

export default function OwnerPropertiesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { status, user, sessionGeneration, credentialForUser } = useAuth();

  const isAuthActive = status === 'authenticated' && user?.role === 'owner';
  const ownerId = isAuthActive && user ? user.id : '';
  const wizardSession = useWizardSession(ownerId, sessionGeneration);

  const profileQuery = useQuery({
    queryKey: ['owner-profile', ownerId, sessionGeneration],
    enabled: Boolean(isAuthActive && ownerId && !wizardSession.refusedMessage),
    retry: false,
    queryFn: async ({ signal }) => {
      if (!isAuthActive || !user) {
        throw new ApiError('UNAUTHORIZED', 'Authentication required.', 401);
      }
      const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
      try {
        const res = await getMyProfileApi(credentialForUser(user.id), signal);
        if (!isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
          throw new ApiError('UNAUTHORIZED', 'Session invalidated.', 401);
        }
        return res;
      } catch (err) {
        if (isAccountWideDenial(err)) {
          setWizardRefused(
            ownerId,
            sessionGeneration,
            err instanceof ApiError ? err.message : 'Authorization refused.',
          );
          queryClient.removeQueries({
            queryKey: ownerPropertyQueryKeys.all(ownerId, sessionGeneration),
          });
        }
        throw err;
      }
    },
  });

  const isApprovedOwner = profileQuery.data?.account.owner_application_status === 'approved';

  const propertiesQuery = useQuery({
    queryKey: ownerPropertyQueryKeys.list(ownerId, sessionGeneration),
    enabled: Boolean(isAuthActive && ownerId && isApprovedOwner && !wizardSession.refusedMessage),
    retry: false,
    queryFn: async ({ signal }) => {
      if (!isAuthActive || !user) {
        throw new ApiError('UNAUTHORIZED', 'Authentication required.', 401);
      }
      const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
      try {
        const res = await listOwnerProperties(credentialForUser(user.id), signal);
        if (!isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
          throw new ApiError('UNAUTHORIZED', 'Session invalidated.', 401);
        }
        return res;
      } catch (err) {
        if (isAccountWideDenial(err)) {
          setWizardRefused(
            ownerId,
            sessionGeneration,
            err instanceof ApiError ? err.message : 'Authorization refused.',
          );
          queryClient.removeQueries({
            queryKey: ownerPropertyQueryKeys.all(ownerId, sessionGeneration),
          });
        }
        throw err;
      }
    },
  });

  if (!isAuthActive) {
    return (
      <Screen title="Properties" subtitle="Checking session">
        <Skeleton />
      </Screen>
    );
  }

  if (wizardSession.refusedMessage) {
    return (
      <Screen title="Properties" subtitle="Access restricted">
        <Badge label={wizardSession.refusedMessage} tone="error" />
      </Screen>
    );
  }

  if (profileQuery.isLoading) {
    return (
      <Screen title="Properties" subtitle="Checking owner approval">
        <Skeleton />
      </Screen>
    );
  }

  if (profileQuery.isError) {
    return (
      <Screen title="Properties" subtitle="Could not verify owner status">
        <Badge
          label={
            profileQuery.error instanceof Error
              ? profileQuery.error.message
              : 'Failed to load owner profile.'
          }
          tone="error"
        />
        <Button label="Retry" onPress={() => void profileQuery.refetch()} />
      </Screen>
    );
  }

  if (!isApprovedOwner) {
    return (
      <Screen title="Properties" subtitle="Owner approval required">
        <Card>
          <View style={styles.section}>
            <Badge
              label="Complete and obtain approval for your Owner application before creating property listings."
              tone="warning"
            />
            <Button
              label="Open Owner application"
              onPress={() => router.push('/owner/application')}
            />
          </View>
        </Card>
      </Screen>
    );
  }

  const items = propertiesQuery.data ?? [];

  return (
    <Screen title="Properties" subtitle="Create drafts, upload photos, and submit for review">
      <Button
        label={
          wizardSession.createPending
            ? 'Creating draft...'
            : wizardSession.createUncertain
              ? 'Resolve pending draft before creating'
              : 'Create property'
        }
        disabled={wizardSession.createPending || wizardSession.createUncertain}
        onPress={() => router.push('/owner/properties/new' as Href)}
      />

      {wizardSession.createUncertain ? (
        <Card>
          <View style={styles.section}>
            <Badge
              label={
                wizardSession.createError ??
                'A previous draft creation did not finish cleanly. Refresh below to check whether it was saved.'
              }
              tone="warning"
            />
            <Button
              label="Refresh listings"
              variant="secondary"
              onPress={() => void propertiesQuery.refetch()}
            />
          </View>
        </Card>
      ) : null}

      {propertiesQuery.isLoading ? <Skeleton /> : null}

      {propertiesQuery.isError ? (
        <Card>
          <View style={styles.section}>
            <Badge
              label={
                propertiesQuery.error instanceof Error
                  ? propertiesQuery.error.message
                  : 'Could not load your listings.'
              }
              tone="error"
            />
            <Button
              label="Retry"
              variant="secondary"
              onPress={() => void propertiesQuery.refetch()}
            />
          </View>
        </Card>
      ) : null}

      {!propertiesQuery.isLoading && !propertiesQuery.isError && items.length === 0 ? (
        <EmptyState
          title="No listings yet"
          message="Create your first PG or hostel draft to add rooms, map pin, and photos."
        />
      ) : null}

      {items.map((item) => {
        const editable = isPropertyEditable(item.status);
        const activeRooms = item.rooms.filter((r) => r.is_active);
        const minRent =
          activeRooms.length > 0 ? Math.min(...activeRooms.map((r) => r.monthly_rent)) : null;
        const totalBeds = activeRooms.reduce((sum, r) => sum + r.total_beds, 0);
        const availableBeds = activeRooms.reduce((sum, r) => sum + r.available_beds, 0);
        const activeImageCount = item.images.filter((img) => img.is_active).length;

        return (
          <Card key={item.id}>
            <View style={styles.section}>
              <View style={styles.headerRow}>
                <Body>{item.name}</Body>
                <Badge label={statusLabel(item.status)} tone={statusTone(item.status)} />
              </View>
              <Body muted>
                {item.location?.public_address_text ?? 'Location not set'} · From{' '}
                {formatRupees(minRent)}/mo · {availableBeds}/{totalBeds} beds · {activeImageCount}{' '}
                photo(s)
              </Body>
              {item.review_notes ? (
                <Badge label={`Note: ${item.review_notes}`} tone="warning" />
              ) : null}
              <Button
                label={
                  editable
                    ? item.status === 'changes_requested'
                      ? 'Fix requested changes'
                      : 'Resume draft'
                    : 'View status'
                }
                variant={editable ? 'primary' : 'secondary'}
                onPress={() => router.push(`/owner/properties/${item.id}/edit` as Href)}
              />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: t.spacing.md },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: t.spacing.sm,
    flexWrap: 'wrap',
  },
});
