import { useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { BedDouble, BedSingle, Check, Minus, Plus, RefreshCw, Users } from 'lucide-react-native';
import {
  roomKey,
  shownBeds,
  type OwnerAvailabilitySession,
} from '../../lib/owner-availability-session';
import type { OwnerDashboardRoomItem } from '../../lib/owner-dashboard-api';
import { formatRupees, sharingLabel, type SharingType } from '../../lib/owner-properties-api';
import { tokens as t } from '../../theme';
import { StyledPressable } from '../styled-pressable';
import { Badge, Body } from '../ui';

const SHARING_VISUAL: Record<SharingType, { bg: string; fg: string }> = {
  single: { bg: '#ede9fe', fg: '#6d4aff' },
  double: { bg: '#dbeafe', fg: '#2563eb' },
  triple: { bg: '#dcfce7', fg: '#059669' },
  four: { bg: '#fef3c7', fg: '#d97706' },
};

function SharingIcon({ type }: { type: SharingType }) {
  const { bg, fg } = SHARING_VISUAL[type];
  const Icon = type === 'single' ? BedSingle : type === 'double' ? BedDouble : Users;
  return (
    <View style={[styles.iconWell, { backgroundColor: bg }]}>
      <Icon size={16} color={fg} accessible={false} />
    </View>
  );
}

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
      style={[styles.step, disabled && styles.stepDisabled]}
      pressedStyle={styles.stepPressed}
    >
      <Icon size={18} color={t.colors.violet} strokeWidth={2.5} accessible={false} />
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
  const isFull = room.available_beds === 0;

  const refresh = async () => {
    setRefreshing(true);
    await session.refresh(propertyName, room);
    setRefreshing(false);
  };

  return (
    <View style={styles.room} testID={`room-availability-${room.id}`}>
      {/* Header row: sharing icon, title/rent, availability pill */}
      <View style={styles.topRow}>
        <SharingIcon type={room.sharing_type} />
        <View style={styles.titleCol}>
          <Text style={styles.roomTitle}>
            {sharing} · {formatRupees(room.monthly_rent)}/month
          </Text>
          <View style={[styles.availPill, isFull ? styles.availFull : styles.availOpen]}>
            <Text style={[styles.availText, isFull ? styles.availTextFull : styles.availTextOpen]}>
              {isFull
                ? `Currently full · 0 of ${room.total_beds} beds available`
                : `${room.available_beds} of ${room.total_beds} beds available`}
            </Text>
          </View>
        </View>
      </View>

      {editable ? (
        <>
          <View style={styles.controlsRow}>
            <View style={styles.stepper}>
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

            <View style={styles.actionBtns}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  changed
                    ? `Save ${beds} available beds for ${roomName}`
                    : `Confirm still accurate for ${roomName}`
                }
                accessibilityState={{ disabled: locked, busy: pending }}
                disabled={locked}
                onPress={() => void session.save(propertyName, room, bearer)}
                style={[
                  styles.actionPill,
                  changed ? styles.savePill : styles.confirmPill,
                  locked && styles.btnDisabled,
                ]}
              >
                {pending ? (
                  <ActivityIndicator size="small" color={changed ? '#ffffff' : t.colors.violet} />
                ) : changed ? (
                  <Check size={14} color="#ffffff" strokeWidth={2.8} accessible={false} />
                ) : null}
                <Text style={[styles.actionText, changed ? styles.saveText : styles.confirmText]}>
                  {changed ? 'Save' : 'Confirm still accurate'}
                </Text>
              </Pressable>

              {beds > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Mark full: ${roomName}`}
                  accessibilityState={{ disabled: locked }}
                  disabled={locked}
                  onPress={() => session.setDraft(room, 0)}
                  style={[styles.actionPill, styles.fullPill, locked && styles.btnDisabled]}
                >
                  <Text style={styles.fullText}>Mark full</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {changed ? (
            <View style={styles.unsavedRow}>
              <Text style={styles.unsavedText}>
                Not saved yet: {room.available_beds} → {beds}
              </Text>
            </View>
          ) : null}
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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Refresh availability for ${roomName}`}
              accessibilityState={{ busy: refreshing }}
              disabled={refreshing}
              onPress={() => void refresh()}
              style={styles.refreshBtn}
            >
              {refreshing ? (
                <ActivityIndicator size="small" color={t.colors.violet} />
              ) : (
                <RefreshCw size={14} color={t.colors.violet} accessible={false} />
              )}
              <Text style={styles.refreshText}>Refresh</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  room: {
    gap: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    borderRadius: 14,
    backgroundColor: '#f8f7fc',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  iconWell: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    flex: 1,
    gap: 4,
  },
  roomTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    color: t.colors.navy,
  },
  availPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  availOpen: { backgroundColor: '#dcfce7' },
  availFull: { backgroundColor: '#fef3c7' },
  availText: { fontFamily: t.fonts.bold, fontSize: 11 },
  availTextOpen: { color: '#047857' },
  availTextFull: { color: '#b45309' },
  controlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  stepper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e4e1f0',
    padding: 3,
    gap: 4,
  },
  step: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: '#f5f3ff',
  },
  stepPressed: {
    backgroundColor: '#ede9fe',
  },
  stepDisabled: {
    opacity: 0.4,
  },
  count: {
    minWidth: 52,
    textAlign: 'center',
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.navy,
  },
  actionBtns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
  },
  confirmPill: {
    backgroundColor: '#ede9fe',
    borderWidth: 1,
    borderColor: '#ddd6fe',
  },
  savePill: {
    backgroundColor: t.colors.violet,
  },
  fullPill: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
  },
  actionText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
  },
  confirmText: { color: t.colors.violet },
  saveText: { color: '#ffffff' },
  fullText: { color: '#be123c', fontFamily: t.fonts.bold, fontSize: 12 },
  btnDisabled: {
    opacity: 0.5,
  },
  unsavedRow: {
    backgroundColor: '#eff6ff',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  unsavedText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: '#1e40af',
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    borderRadius: 999,
    backgroundColor: '#ede9fe',
    paddingHorizontal: 14,
    alignSelf: 'flex-start',
  },
  refreshText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.violet,
  },
});
