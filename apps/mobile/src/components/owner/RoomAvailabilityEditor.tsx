import { useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import {
  roomKey,
  shownBeds,
  type OwnerAvailabilitySession,
} from '../../lib/owner-availability-session';
import type { OwnerDashboardRoomItem } from '../../lib/owner-dashboard-api';
import { formatRupees, sharingLabel } from '../../lib/owner-properties-api';
import { tokens as t } from '../../theme';
import { StyledPressable } from '../styled-pressable';
import { Badge, Body, Button } from '../ui';

function StepButton({
  label,
  disabled,
  onPress,
  Icon,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
  Icon: typeof Minus;
}) {
  return (
    <StyledPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.step, disabled && { opacity: 0.4 }]}
      pressedStyle={{ backgroundColor: t.colors.lavender }}
    >
      <Icon size={20} color={t.colors.indigo} accessible={false} />
    </StyledPressable>
  );
}

/**
 * Bed availability of one room. The count, lock and feedback all live in the availability
 * session, so nothing is lost when this editor remounts.
 */
export function RoomAvailabilityEditor({
  propertyName,
  room,
  editable,
  session,
  bearer,
}: {
  propertyName: string;
  room: OwnerDashboardRoomItem;
  editable: boolean;
  session: OwnerAvailabilitySession;
  bearer: () => string | null;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const { writes, drafts, saved } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const key = roomKey(room);
  const write = writes[key];
  const draft = drafts[key];
  const notice = saved[key];
  const problem = write?.problem ?? null;
  const pending = write !== undefined && problem === null;
  const locked = pending || problem?.locked === true;
  const beds = shownBeds(drafts, room);
  const changed = beds !== room.available_beds;
  const superseded =
    draft !== undefined && draft.version !== room.updated_at && draft.beds !== room.available_beds;
  const sharing = sharingLabel(room.sharing_type);
  const roomName = `${propertyName}, ${sharing} room`;

  const refresh = async () => {
    setRefreshing(true);
    await session.refresh(propertyName, room);
    setRefreshing(false);
  };

  return (
    <View style={styles.room} testID={`room-availability-${room.id}`}>
      <Body>
        {sharing} · {formatRupees(room.monthly_rent)}/month
      </Body>
      <Badge
        label={
          room.available_beds === 0
            ? `Currently full · 0 of ${room.total_beds} beds available`
            : `${room.available_beds} of ${room.total_beds} beds available`
        }
        tone={room.available_beds === 0 ? 'warning' : 'success'}
      />

      {editable ? (
        <>
          <View style={styles.row}>
            <StepButton
              label={`Decrease available beds for ${roomName}`}
              disabled={locked || beds <= 0}
              onPress={() => session.adjust(room, -1)}
              Icon={Minus}
            />
            <Text
              accessibilityLabel={`${beds} of ${room.total_beds} beds selected`}
              accessibilityLiveRegion="polite"
              style={styles.count}
            >
              {beds} / {room.total_beds}
            </Text>
            <StepButton
              label={`Increase available beds for ${roomName}`}
              disabled={locked || beds >= room.total_beds}
              onPress={() => session.adjust(room, 1)}
              Icon={Plus}
            />
          </View>
          {changed ? (
            <Badge label={`Not saved yet: ${room.available_beds} → ${beds}`} tone="info" />
          ) : null}
          <View style={styles.row}>
            <Button
              label={changed ? 'Save' : 'Confirm still accurate'}
              accessibilityLabel={
                changed
                  ? `Save ${beds} available beds for ${roomName}`
                  : `Confirm still accurate for ${roomName}`
              }
              variant={changed ? 'primary' : 'secondary'}
              loading={pending}
              disabled={locked}
              onPress={() => void session.save(propertyName, room, bearer)}
            />
            {beds > 0 ? (
              <Button
                label="Mark full"
                accessibilityLabel={`Mark full: ${roomName}`}
                variant="secondary"
                disabled={locked}
                onPress={() => session.setDraft(room, 0)}
              />
            ) : null}
          </View>
        </>
      ) : null}

      {notice && !changed && !write ? <Badge label={notice.text} tone="success" /> : null}
      {superseded && !write ? (
        <Badge
          label={`This room changed elsewhere, so your unsaved count of ${draft.beds} was not used. The latest count is shown.`}
          tone="warning"
        />
      ) : null}
      {problem ? (
        <View style={styles.section}>
          <Badge label={problem.message} tone={problem.tone} />
          {write?.refreshFailed ? (
            <Body muted>
              The latest count could not be loaded. Check your connection and refresh again.
            </Body>
          ) : null}
          {problem.locked ? (
            <Button
              label="Refresh"
              accessibilityLabel={`Refresh availability for ${roomName}`}
              variant="secondary"
              loading={refreshing}
              onPress={() => void refresh()}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: t.spacing.sm },
  room: {
    gap: t.spacing.md,
    padding: t.spacing.md,
    borderWidth: 1,
    borderColor: t.colors.border,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.ivory,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.spacing.sm },
  step: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: t.colors.borderStrong,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.surface,
  },
  count: {
    minWidth: 72,
    textAlign: 'center',
    fontFamily: t.fonts.bold,
    fontSize: 18,
    lineHeight: 26,
    color: t.colors.charcoal,
  },
});
