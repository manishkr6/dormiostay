import { useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { Screen } from '../../src/components/screen';
import { OwnerAccessNotice } from '../../src/components/owner/OwnerAccessNotice';
import { OwnerAvailabilityCard } from '../../src/components/owner/OwnerAvailabilityCard';
import { Badge, Body, Button, EmptyState, ErrorState, Skeleton } from '../../src/components/ui';
import { useOwnerAccess, useOwnerDashboard } from '../../src/hooks/use-owner-access';
import { useScreenFocus } from '../../src/hooks/use-screen-focus';
import { useOwnerAvailabilitySession } from '../../src/lib/owner-availability-session';
import { DASHBOARD_MAX_OFFSET, DASHBOARD_PAGE_SIZE } from '../../src/lib/owner-dashboard-api';
import { canonicalId, isSameId } from '../../src/lib/response-validation';
import { useAuth } from '../../src/providers/auth-context';
import { tokens as t } from '../../src/theme';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default function OwnerAvailabilityScreen() {
  const { user, sessionGeneration } = useAuth();
  if (user?.role !== 'owner') return null;
  return (
    <OwnerAvailability
      key={`${user.id}:${sessionGeneration}`}
      ownerId={user.id}
      accountStatus={user.status}
    />
  );
}

function OwnerAvailability({ ownerId, accountStatus }: { ownerId: string; accountStatus: string }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ property?: string | string[] }>();
  const linked = (Array.isArray(params.property) ? params.property[0] : params.property) || '';
  // The server writes UUIDs in lower case; a link may not.
  const selectedId = canonicalId(linked);
  const [offset, setOffset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const access = useOwnerAccess();
  const [session] = useOwnerAvailabilitySession(ownerId, access.sessionGeneration, accountStatus);

  const pageQuery = useOwnerDashboard(access, accountStatus, { offset });
  const data = access.approved ? pageQuery.data : undefined;

  // A linked listing may be on any page, so one that is not on this page is loaded on its own.
  const onPage = data?.properties.find((property) => isSameId(property.id, selectedId));
  const loadSelected = data !== undefined && onPage === undefined && UUID.test(selectedId);
  const selectedQuery = useOwnerDashboard(access, accountStatus, {
    propertyId: selectedId,
    enabled: loadSelected,
  });
  const selected =
    onPage ??
    (loadSelected
      ? selectedQuery.data?.properties.find((property) => isSameId(property.id, selectedId))
      : undefined);

  const reload = async () => {
    if (!access.canRead) {
      if (access.authActive && !access.refused)
        await access.profileQuery.refetch({ cancelRefetch: false });
      return;
    }
    await Promise.all([
      pageQuery.refetch({ cancelRefetch: false }),
      loadSelected ? selectedQuery.refetch({ cancelRefetch: false }) : undefined,
    ]);
  };
  useScreenFocus(() => void reload());

  if (!access.approved)
    return (
      <OwnerAccessNotice
        access={access}
        title="Availability"
        approvalMessage="Once your Owner application is approved, you can update your bed counts here."
      />
    );

  // The last page can disappear while it is open.
  if (data && data.properties.length === 0 && offset > 0) setOffset(0);

  const goToPage = (nextOffset: number) => {
    setOffset(nextOffset);
    AccessibilityInfo.announceForAccessibility(
      `Page ${Math.floor(nextOffset / DASHBOARD_PAGE_SIZE) + 1}`,
    );
  };
  const others =
    data?.properties.filter((property) => !selected || !isSameId(property.id, selected.id)) ?? [];
  const cardProps = {
    staleThresholdDays: data?.stale_threshold_days ?? 14,
    session,
    bearer: access.bearer,
  };

  return (
    <Screen
      title="Availability"
      subtitle="Keep bed counts current so students can trust them"
      safeBottom={false}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void reload().finally(() => setRefreshing(false));
      }}
    >
      {!data ? (
        pageQuery.isError ? (
          <ErrorState
            message={pageQuery.error.message}
            onRetry={() => void pageQuery.refetch({ cancelRefetch: false })}
          />
        ) : (
          <Skeleton />
        )
      ) : (
        <>
          {pageQuery.isError ? (
            <Badge label="Couldn’t refresh. Showing the last loaded bed counts." tone="warning" />
          ) : null}

          {selectedId ? (
            <>
              {selected ? (
                <OwnerAvailabilityCard property={selected} {...cardProps} />
              ) : loadSelected && selectedQuery.isPending ? (
                <Skeleton />
              ) : loadSelected && selectedQuery.isError ? (
                <ErrorState
                  message="Couldn’t load the selected listing."
                  onRetry={() => void selectedQuery.refetch({ cancelRefetch: false })}
                />
              ) : (
                <Badge label="We couldn’t find that listing among yours." tone="warning" />
              )}
              <Button
                label="Close selected listing"
                variant="ghost"
                onPress={() => router.setParams({ property: '' })}
              />
            </>
          ) : null}

          {data.total_properties === 0 ? (
            <>
              <EmptyState
                title="No listings yet"
                message="Create a property and add rooms to manage bed availability here."
              />
              <Button
                label="Create property"
                onPress={() => router.push('/owner/properties/new' as Href)}
              />
            </>
          ) : null}

          {others.map((property) => (
            <OwnerAvailabilityCard key={property.id} property={property} {...cardProps} />
          ))}

          {data.total_properties > DASHBOARD_PAGE_SIZE ? (
            <View style={styles.pager}>
              <Button
                label="Previous"
                accessibilityLabel="Previous page of listings"
                variant="secondary"
                disabled={offset === 0}
                onPress={() => goToPage(Math.max(0, offset - DASHBOARD_PAGE_SIZE))}
              />
              <Body muted>
                Page {Math.floor(offset / DASHBOARD_PAGE_SIZE) + 1} of{' '}
                {Math.ceil(data.total_properties / DASHBOARD_PAGE_SIZE)}
              </Body>
              <Button
                label="Next"
                accessibilityLabel="Next page of listings"
                variant="secondary"
                disabled={
                  offset + DASHBOARD_PAGE_SIZE >= data.total_properties ||
                  offset + DASHBOARD_PAGE_SIZE > DASHBOARD_MAX_OFFSET
                }
                onPress={() => goToPage(offset + DASHBOARD_PAGE_SIZE)}
              />
            </View>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pager: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing.sm,
  },
});
