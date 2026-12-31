import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { type Href, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { OwnerAccessNotice } from '../../../src/components/owner/OwnerAccessNotice';
import { Screen } from '../../../src/components/screen';
import { Badge, Body, Button, Card, EmptyState, Skeleton } from '../../../src/components/ui';
import { useOwnerAccess } from '../../../src/hooks/use-owner-access';
import { useScreenFocus } from '../../../src/hooks/use-screen-focus';
import { propertyRoute } from '../../../src/lib/linking';
import { readOwnerData } from '../../../src/lib/owner-access';
import {
  formatRupees,
  isAvailabilityEditable,
  isPropertyEditable,
  listOwnerProperties,
  ownerPropertyQueryKeys,
  statusLabel,
  statusTone,
} from '../../../src/lib/owner-properties-api';
import { tokens as t } from '../../../src/theme';

export default function OwnerPropertiesScreen() {
  const router = useRouter();
  const access = useOwnerAccess();
  const { ownerId, sessionGeneration, session: wizardSession, profileQuery } = access;
  const [refreshing, setRefreshing] = useState(false);

  const propertiesQuery = useQuery({
    queryKey: ownerPropertyQueryKeys.list(ownerId, sessionGeneration),
    enabled: access.canRead,
    retry: false,
    networkMode: 'always',
    queryFn: ({ signal }) =>
      readOwnerData(access.scope, access.bearer, (token) =>
        listOwnerProperties(token, ownerId, signal),
      ),
  });

  const reload = async () => {
    if (access.canRead) await propertiesQuery.refetch({ cancelRefetch: false });
    else if (access.authActive && !access.refused)
      await profileQuery.refetch({ cancelRefetch: false });
  };
  useScreenFocus(() => void reload());

  if (!access.authActive) {
    return (
      <Screen title="Properties" subtitle="Checking session">
        <Skeleton />
      </Screen>
    );
  }

  if (!access.approved) {
    return (
      <OwnerAccessNotice
        access={access}
        title="Properties"
        approvalMessage="Complete and obtain approval for your Owner application before creating property listings."
      />
    );
  }

  const items = propertiesQuery.data ?? [];

  return (
    <Screen
      title="Properties"
      subtitle="Create drafts, upload photos, and submit for review"
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void reload().finally(() => setRefreshing(false));
      }}
    >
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
              {item.rejection_reason ? (
                <Badge label={`Rejection reason: ${item.rejection_reason}`} tone="error" />
              ) : null}
              {item.suspension_reason ? (
                <Badge label={`Suspension reason: ${item.suspension_reason}`} tone="error" />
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
              {item.status === 'approved' ? (
                <Button
                  label="View public page"
                  accessibilityLabel={`View the public page of ${item.name}`}
                  variant="secondary"
                  onPress={() =>
                    router.push(propertyRoute({ slug: item.slug, institutionId: null }) as Href)
                  }
                />
              ) : null}
              {isAvailabilityEditable(item.status) && activeRooms.length > 0 ? (
                <Button
                  label="Update beds"
                  accessibilityLabel={`Update beds for ${item.name}`}
                  variant="secondary"
                  onPress={() =>
                    router.push(
                      `/owner/availability?property=${encodeURIComponent(item.id)}` as Href,
                    )
                  }
                />
              ) : null}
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
