import { Text, View, StyleSheet } from 'react-native';
import { Button } from './ui';
import { PriceDisplay } from './price-display';
import { tokens as t } from '../theme';
import type { RoomConfiguration } from '../fixtures/mock-listings';

export interface RoomConfigCardProps {
  room: RoomConfiguration;
  isSelected?: boolean;
  onSelect?: (room: RoomConfiguration) => void;
}

export function RoomConfigCard({ room, isSelected = false, onSelect }: RoomConfigCardProps) {
  return (
    <View style={[styles.card, isSelected && styles.cardSelected]}>
      <View style={styles.headerRow}>
        <Text style={styles.sharingTitle}>{room.sharingType} Sharing</Text>
        <Text style={[styles.bedsStatus, room.availableBeds === 0 && styles.fullStatus]}>
          {room.availableBeds > 0 ? `${room.availableBeds} beds available` : 'Currently Full'}
        </Text>
      </View>

      <View style={styles.priceRow}>
        <PriceDisplay amount={room.monthlyRent} prefix="" />
        <Text style={styles.depositNote}>
          Deposit: ₹{room.securityDeposit.toLocaleString('en-IN')}
        </Text>
      </View>

      {room.amenities.length > 0 && (
        <Text style={styles.amenitiesText}>{room.amenities.join(' • ')}</Text>
      )}

      <Button
        label={isSelected ? 'Selected' : 'Select Room'}
        variant={isSelected ? 'primary' : 'secondary'}
        disabled={room.availableBeds === 0}
        onPress={() => onSelect?.(room)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radius.control,
    borderWidth: 1,
    borderColor: t.colors.border,
    padding: 14,
    gap: 8,
  },
  cardSelected: {
    borderColor: t.colors.violet,
    borderWidth: 2,
    backgroundColor: '#faf8ff',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sharingTitle: {
    fontSize: 15,
    fontFamily: t.fonts.bold,
    color: t.colors.indigo,
  },
  bedsStatus: {
    fontSize: 12,
    fontFamily: t.fonts.medium,
    color: t.colors.successText,
  },
  fullStatus: {
    color: t.colors.errorText,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  depositNote: {
    fontSize: 11,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
  },
  amenitiesText: {
    fontSize: 12,
    fontFamily: t.fonts.body,
    color: t.colors.charcoal,
  },
});
