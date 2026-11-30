import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Minus, Plus, Sparkles } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Badge, Card, Heading } from '../../src/components/ui';
import { useFeedback } from '../../src/providers/feedback';
import { tokens as t } from '../../src/theme';

interface RoomInventory {
  id: string;
  roomName: string;
  type: string;
  totalBeds: number;
  availableBeds: number;
}

export default function OwnerAvailabilityScreen() {
  const showFeedback = useFeedback();

  const [rooms, setRooms] = useState<RoomInventory[]>([
    {
      id: 'r1',
      roomName: 'Room 101 (Balcony)',
      type: 'Single Sharing',
      totalBeds: 1,
      availableBeds: 0,
    },
    {
      id: 'r2',
      roomName: 'Room 102 (Valley View)',
      type: 'Double Sharing',
      totalBeds: 2,
      availableBeds: 1,
    },
    {
      id: 'r3',
      roomName: 'Room 103 (East Facing)',
      type: 'Double Sharing',
      totalBeds: 2,
      availableBeds: 2,
    },
    {
      id: 'r4',
      roomName: 'Room 201 (Corner Suite)',
      type: 'Triple Sharing',
      totalBeds: 3,
      availableBeds: 1,
    },
  ]);

  const updateBeds = (roomId: string, delta: number) => {
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id === roomId) {
          const nextVal = Math.max(0, Math.min(r.totalBeds, r.availableBeds + delta));
          return { ...r, availableBeds: nextVal };
        }
        return r;
      }),
    );
    showFeedback({
      message: 'Bed vacancy updated in real-time (Local preview).',
      tone: 'info',
    });
  };

  const totalVacant = rooms.reduce((acc, r) => acc + r.availableBeds, 0);
  const totalBeds = rooms.reduce((acc, r) => acc + r.totalBeds, 0);

  return (
    <Screen
      title="Bed Availability"
      subtitle="Manage single-tap room-by-room bed inventory"
      safeBottom={false}
    >
      <View style={styles.banner}>
        <Sparkles size={16} color={t.colors.indigo} />
        <Text style={styles.bannerText}>
          Instant Inventory Sync: Tap steppers to mark beds occupied or vacant.
        </Text>
      </View>

      {/* Summary KPI */}
      <Card style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <View>
            <Text style={styles.summaryLabel}>Total Vacant Beds</Text>
            <Text style={styles.summaryVal}>
              {totalVacant} / {totalBeds} Available
            </Text>
          </View>
          <Badge
            label={totalVacant > 0 ? 'Accepting Students' : 'Fully Booked'}
            tone={totalVacant > 0 ? 'success' : 'warning'}
          />
        </View>
      </Card>

      <Heading>Pine Ridge Residency Rooms</Heading>

      <View style={{ gap: 10 }}>
        {rooms.map((room) => (
          <Card key={room.id} style={styles.roomCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.roomName}>{room.roomName}</Text>
              <Text style={styles.roomType}>{room.type}</Text>
              <Text style={styles.roomMeta}>
                Capacity: {room.totalBeds} {room.totalBeds === 1 ? 'bed' : 'beds'}
              </Text>
            </View>

            {/* Stepper Control */}
            <View style={styles.stepperContainer}>
              <TouchableOpacity
                onPress={() => updateBeds(room.id, -1)}
                disabled={room.availableBeds <= 0}
                style={[styles.stepperBtn, room.availableBeds <= 0 && styles.stepperBtnDisabled]}
                accessibilityRole="button"
                accessibilityLabel={`Decrease available beds for ${room.roomName}`}
              >
                <Minus
                  size={16}
                  color={room.availableBeds <= 0 ? t.colors.border : t.colors.charcoal}
                />
              </TouchableOpacity>

              <View style={styles.stepperValueBox}>
                <Text style={styles.stepperValue}>{room.availableBeds}</Text>
                <Text style={styles.stepperUnit}>vacant</Text>
              </View>

              <TouchableOpacity
                onPress={() => updateBeds(room.id, 1)}
                disabled={room.availableBeds >= room.totalBeds}
                style={[
                  styles.stepperBtn,
                  room.availableBeds >= room.totalBeds && styles.stepperBtnDisabled,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Increase available beds for ${room.roomName}`}
              >
                <Plus
                  size={16}
                  color={room.availableBeds >= room.totalBeds ? t.colors.border : t.colors.charcoal}
                />
              </TouchableOpacity>
            </View>
          </Card>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EEF2FF',
    borderColor: '#C7D2FE',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    color: t.colors.indigo,
    fontFamily: t.fonts.body,
    lineHeight: 16,
  },
  summaryCard: {
    padding: 14,
    backgroundColor: '#F8FAFC',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 12,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
  },
  summaryVal: {
    fontSize: 18,
    color: t.colors.charcoal,
    fontFamily: t.fonts.bold,
    marginTop: 2,
  },
  roomCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
  },
  roomName: {
    fontSize: 14,
    fontFamily: t.fonts.bold,
    color: t.colors.indigo,
  },
  roomType: {
    fontSize: 12,
    color: t.colors.slate,
    fontFamily: t.fonts.medium,
    marginTop: 2,
  },
  roomMeta: {
    fontSize: 11,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
    marginTop: 2,
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    padding: 4,
    gap: 6,
  },
  stepperBtn: {
    width: 32,
    height: 32,
    backgroundColor: t.colors.surface,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: t.colors.border,
  },
  stepperBtnDisabled: {
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB',
  },
  stepperValueBox: {
    alignItems: 'center',
    minWidth: 40,
  },
  stepperValue: {
    fontSize: 15,
    fontFamily: t.fonts.bold,
    color: t.colors.charcoal,
  },
  stepperUnit: {
    fontSize: 9,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
  },
});
