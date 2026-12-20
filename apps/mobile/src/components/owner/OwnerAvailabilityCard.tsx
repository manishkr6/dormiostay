import { StyleSheet, View } from 'react-native';
import { type Href, useRouter } from 'expo-router';
import { describeFreshness } from '../../../../property-detail';
import type { OwnerAvailabilitySession } from '../../lib/owner-availability-session';
import type { OwnerDashboardPropertyItem } from '../../lib/owner-dashboard-api';
import {
  isAvailabilityEditable,
  isPropertyEditable,
  statusLabel,
  statusTone,
} from '../../lib/owner-properties-api';
import { tokens as t } from '../../theme';
import { Badge, Body, Button, Card, Heading } from '../ui';
import { RoomAvailabilityEditor } from './RoomAvailabilityEditor';

export function OwnerAvailabilityCard({
  property,
  staleThresholdDays,
  session,
  bearer,
}: {
  property: OwnerDashboardPropertyItem;
  staleThresholdDays: number;
  session: OwnerAvailabilitySession;
  bearer: () => string | null;
}) {
  const router = useRouter();
  const editable = isAvailabilityEditable(property.status);
  return (
    <Card testID={`availability-card-${property.id}`}>
      <Heading>{property.name}</Heading>
      <View style={styles.row}>
        <Badge label={statusLabel(property.status)} tone={statusTone(property.status)} />
        {property.verification_status === 'verified' ? (
          <Badge label="Verified" tone="success" />
        ) : null}
      </View>
      <Body muted>
        {property.public_address_text ?? 'Location not set'} · {property.available_beds} of{' '}
        {property.total_beds} beds available · {describeFreshness(property).text}
      </Body>
      {property.is_availability_stale ? (
        <Badge
          label={
            property.last_availability_update_at === null
              ? 'Availability has never been confirmed. Check the bed counts below.'
              : `Last updated more than ${staleThresholdDays} days ago. Confirm or change the bed counts below.`
          }
          tone="warning"
        />
      ) : null}
      {!editable ? (
        <Badge
          label={`Bed counts can’t be changed while this listing is ${statusLabel(property.status).toLowerCase()}.`}
          tone="info"
        />
      ) : null}
      {property.rooms.length === 0 ? (
        <>
          <Body muted>No active rooms yet.</Body>
          {isPropertyEditable(property.status) ? (
            <Button
              label="Add rooms"
              accessibilityLabel={`Add rooms to ${property.name}`}
              variant="secondary"
              onPress={() => router.push(`/owner/properties/${property.id}/edit` as Href)}
            />
          ) : null}
        </>
      ) : (
        property.rooms.map((room) => (
          <RoomAvailabilityEditor
            key={room.id}
            propertyName={property.name}
            room={room}
            editable={editable}
            session={session}
            bearer={bearer}
          />
        ))
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm },
});
