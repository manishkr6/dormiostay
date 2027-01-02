import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  ArrowRight,
  BedDouble,
  BedSingle,
  FileText,
  IndianRupee,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react-native';
import {
  formatRupees,
  roomFormSchema,
  sharingLabel,
  type OwnerPropertyDetail,
  type RoomConfiguration,
  type RoomConfigurationCreatePayload,
  type RoomConfigurationUpdatePayload,
  type SharingType,
} from '../../../lib/owner-properties-api';
import { isSameId } from '../../../lib/response-validation';
import { tokens as t } from '../../../theme';
import {
  WizardActionButton,
  WizardBanner,
  WizardCard,
  WizardInput,
  WizardOptionChips,
  WizardSectionHeader,
} from './wizard-ui';

const SHARING_OPTIONS: {
  value: SharingType;
  label: string;
  iconBg: string;
  icon: React.ReactNode;
}[] = [
  {
    value: 'single',
    label: 'Single',
    iconBg: '#ede9fe',
    icon: <BedSingle size={15} color="#6d4aff" accessible={false} />,
  },
  {
    value: 'double',
    label: 'Double',
    iconBg: '#dbeafe',
    icon: <BedDouble size={15} color="#2563eb" accessible={false} />,
  },
  {
    value: 'triple',
    label: 'Triple',
    iconBg: '#dcfce7',
    icon: <Users size={15} color="#059669" accessible={false} />,
  },
  {
    value: 'four',
    label: 'Four-sharing',
    iconBg: '#fef3c7',
    icon: <Users size={15} color="#d97706" accessible={false} />,
  },
];

export interface Step3RoomsPricingProps {
  property: OwnerPropertyDetail;
  saving: boolean;
  disabled: boolean;
  roomPending: boolean;
  roomUncertainMessage: string | null;
  serverError: string | null;
  onDirtyChange: (dirty: boolean) => void;
  onCreateRoom: (payload: RoomConfigurationCreatePayload) => Promise<boolean>;
  onUpdateRoom: (roomId: string, payload: RoomConfigurationUpdatePayload) => Promise<boolean>;
  onDeactivateRoom: (roomId: string) => Promise<boolean>;
  onRefreshProperty: () => Promise<void>;
  onContinue: () => void;
}

export function Step3RoomsPricing({
  property,
  saving,
  disabled,
  roomPending,
  roomUncertainMessage,
  serverError,
  onDirtyChange,
  onCreateRoom,
  onUpdateRoom,
  onDeactivateRoom,
  onRefreshProperty,
  onContinue,
}: Step3RoomsPricingProps) {
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [loadedRoom, setLoadedRoom] = useState<RoomConfiguration | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sharing, setSharing] = useState<SharingType>('double');
  const [description, setDescription] = useState('');
  const [monthlyRent, setMonthlyRent] = useState('');
  const [securityDeposit, setSecurityDeposit] = useState('0');
  const [additionalCharges, setAdditionalCharges] = useState('');
  const [totalBeds, setTotalBeds] = useState('2');
  const [availableBeds, setAvailableBeds] = useState('2');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const resetForm = () => {
    setEditingRoomId(null);
    setLoadedRoom(null);
    setSharing('double');
    setDescription('');
    setMonthlyRent('');
    setSecurityDeposit('0');
    setAdditionalCharges('');
    setTotalBeds('2');
    setAvailableBeds('2');
    setFieldErrors({});
    onDirtyChange(false);
  };

  const loadRoomIntoForm = (room: RoomConfiguration) => {
    setEditingRoomId(room.id);
    setLoadedRoom(room);
    setSharing(room.sharing_type);
    setDescription(room.description ?? '');
    setMonthlyRent(String(room.monthly_rent));
    setSecurityDeposit(String(room.security_deposit));
    setAdditionalCharges(room.additional_charges ?? '');
    setTotalBeds(String(room.total_beds));
    setAvailableBeds(String(room.available_beds));
    setFieldErrors({});
    onDirtyChange(false);
  };

  const handleSaveRoom = async () => {
    const parsed = roomFormSchema.safeParse({
      sharing_type: sharing,
      description: description.trim() ? description.trim() : null,
      monthly_rent: monthlyRent,
      security_deposit: securityDeposit,
      additional_charges: additionalCharges.trim() ? additionalCharges.trim() : null,
      total_beds: totalBeds,
      available_beds: availableBeds,
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      return;
    }

    setFieldErrors({});
    const payload: RoomConfigurationCreatePayload = {
      sharing_type: parsed.data.sharing_type,
      description: parsed.data.description ?? null,
      monthly_rent: parsed.data.monthly_rent,
      security_deposit: parsed.data.security_deposit,
      additional_charges: parsed.data.additional_charges ?? null,
      total_beds: parsed.data.total_beds,
      available_beds: parsed.data.available_beds,
    };

    const { available_beds: enteredBeds, ...otherFields } = payload;
    setSubmitting(true);
    const ok = editingRoomId
      ? await onUpdateRoom(
          editingRoomId,
          enteredBeds === loadedRoom?.available_beds ? otherFields : payload,
        )
      : await onCreateRoom(payload);
    setSubmitting(false);

    if (ok) {
      resetForm();
    }
  };

  const activeRoomsCount = property.rooms.filter((r) => r.is_active).length;
  const latestRoom = property.rooms.find(
    (r) => editingRoomId !== null && isSameId(r.id, editingRoomId),
  );
  const outdated =
    !submitting &&
    loadedRoom !== null &&
    latestRoom !== undefined &&
    latestRoom.updated_at !== loadedRoom.updated_at;
  const unlisted = editingRoomId !== null && latestRoom === undefined;
  const locked = disabled || saving || submitting || roomPending || Boolean(roomUncertainMessage);

  return (
    <View style={styles.container}>
      <WizardCard>
        <WizardSectionHeader
          icon={<BedDouble size={18} color="#2563eb" accessible={false} />}
          iconBg="#dbeafe"
          title="Room configurations"
          subtitle="Add at least one active room type before submitting your listing."
          right={
            <View style={styles.countPill}>
              <Text style={styles.countText}>{activeRoomsCount} active</Text>
            </View>
          }
        />

        {serverError ? <WizardBanner tone="error" label={serverError} /> : null}
        {roomPending && !roomUncertainMessage ? (
          <WizardBanner tone="info" label="Saving room configuration..." />
        ) : null}
        {roomUncertainMessage ? (
          <View style={styles.innerStack}>
            <WizardBanner tone="warning" label={roomUncertainMessage} />
            <WizardActionButton
              label="Refresh rooms from server"
              variant="secondary"
              onPress={() => void onRefreshProperty()}
              disabled={saving}
              icon={(color) => <RefreshCw size={15} color={color} accessible={false} />}
            />
          </View>
        ) : null}

        {property.rooms.length === 0 ? (
          <WizardBanner tone="info" label="No room configurations added yet." />
        ) : (
          <View style={styles.roomList}>
            {property.rooms.map((room) => {
              const fillRatio =
                room.total_beds > 0
                  ? Math.min(1, Math.max(0, room.available_beds / room.total_beds))
                  : 0;
              return (
                <View
                  key={room.id}
                  style={[styles.roomCard, !room.is_active && styles.roomCardInactive]}
                >
                  <View style={styles.roomTopRow}>
                    <View style={styles.roomIconWell}>
                      <BedDouble
                        size={17}
                        color={room.is_active ? '#6d4aff' : '#64748b'}
                        accessible={false}
                      />
                    </View>
                    <View style={styles.roomTitleCol}>
                      <Text style={styles.roomTitle}>{sharingLabel(room.sharing_type)}</Text>
                      {room.description ? (
                        <Text style={styles.roomDesc} numberOfLines={2}>
                          {room.description}
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.rentCol}>
                      <Text style={styles.rentAmount}>
                        {formatRupees(room.monthly_rent)}
                        <Text style={styles.rentUnit}>/month</Text>
                      </Text>
                    </View>
                  </View>

                  <View style={styles.roomMetaRow}>
                    <Text style={styles.roomMetaText}>
                      Deposit {formatRupees(room.security_deposit)}
                    </Text>
                    <View
                      style={[
                        styles.statusPill,
                        room.is_active ? styles.statusActive : styles.statusInactive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          room.is_active ? styles.statusTextActive : styles.statusTextInactive,
                        ]}
                      >
                        {room.is_active ? 'Active' : 'Inactive'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.bedsRow}>
                    <View style={styles.bedTrack}>
                      <View
                        style={[
                          styles.bedFill,
                          {
                            width: `${Math.round(fillRatio * 100)}%`,
                            backgroundColor: room.is_active ? '#10b981' : '#94a3b8',
                          },
                        ]}
                      />
                    </View>
                    <Text style={styles.bedsText}>
                      {room.available_beds}/{room.total_beds} beds available
                    </Text>
                  </View>

                  {room.additional_charges ? (
                    <Text style={styles.chargesText}>Charges: {room.additional_charges}</Text>
                  ) : null}

                  <View style={styles.roomActions}>
                    <WizardActionButton
                      label="Edit"
                      variant="secondary"
                      onPress={() => loadRoomIntoForm(room)}
                      disabled={locked}
                      icon={(color) => <Pencil size={13} color={color} accessible={false} />}
                    />
                    {room.is_active ? (
                      <WizardActionButton
                        label="Deactivate"
                        variant="danger"
                        onPress={() => void onDeactivateRoom(room.id)}
                        disabled={locked}
                        icon={(color) => <Trash2 size={13} color={color} accessible={false} />}
                      />
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </WizardCard>

      <WizardCard>
        <WizardSectionHeader
          icon={
            editingRoomId ? (
              <Pencil size={17} color="#2563eb" accessible={false} />
            ) : (
              <Plus size={18} color="#059669" accessible={false} />
            )
          }
          iconBg={editingRoomId ? '#dbeafe' : '#dcfce7'}
          title={editingRoomId ? 'Edit room configuration' : 'Add a room configuration'}
          subtitle="Set sharing type, monthly rent, deposit, and bed counts."
        />

        {outdated ? (
          <View style={styles.innerStack} accessibilityLiveRegion="polite">
            <WizardBanner
              tone="warning"
              label={`This room changed since you opened it: ${latestRoom.available_beds} of ${latestRoom.total_beds} beds are available now. Load the latest details before saving. This replaces what you entered.`}
            />
            <WizardActionButton
              label="Load latest details"
              variant="secondary"
              onPress={() => loadRoomIntoForm(latestRoom)}
              disabled={locked}
              icon={(color) => <RefreshCw size={14} color={color} accessible={false} />}
            />
          </View>
        ) : null}

        <WizardOptionChips
          label="Sharing type"
          value={sharing}
          columns={2}
          options={SHARING_OPTIONS}
          disabled={locked}
          onChange={(next) => {
            setSharing(next);
            onDirtyChange(true);
          }}
        />

        <WizardInput
          label="Room description (optional)"
          value={description}
          onChangeText={(v) => {
            setDescription(v);
            onDirtyChange(true);
          }}
          placeholder="e.g., Balcony Twin with study desk"
          icon={<FileText size={16} color="#6d4aff" accessible={false} />}
          editable={!locked}
          error={fieldErrors.description}
        />

        <View style={styles.twoCol}>
          <View style={styles.col}>
            <WizardInput
              label="Monthly rent (₹)"
              value={monthlyRent}
              onChangeText={(v) => {
                setMonthlyRent(v);
                onDirtyChange(true);
              }}
              keyboardType="number-pad"
              placeholder="9500"
              icon={<IndianRupee size={15} color="#059669" accessible={false} />}
              compact
              editable={!locked}
              error={fieldErrors.monthly_rent}
            />
          </View>
          <View style={styles.col}>
            <WizardInput
              label="Security deposit (₹)"
              value={securityDeposit}
              onChangeText={(v) => {
                setSecurityDeposit(v);
                onDirtyChange(true);
              }}
              keyboardType="number-pad"
              placeholder="10000"
              icon={<ShieldCheck size={15} color="#2563eb" accessible={false} />}
              compact
              editable={!locked}
              error={fieldErrors.security_deposit}
            />
          </View>
        </View>

        <WizardInput
          label="Additional charges (optional)"
          value={additionalCharges}
          onChangeText={(v) => {
            setAdditionalCharges(v);
            onDirtyChange(true);
          }}
          placeholder="e.g., Electricity as per sub-meter"
          icon={<Receipt size={16} color="#d97706" accessible={false} />}
          editable={!locked}
          error={fieldErrors.additional_charges}
        />

        <View style={styles.twoCol}>
          <View style={styles.col}>
            <WizardInput
              label="Total beds"
              value={totalBeds}
              onChangeText={(v) => {
                setTotalBeds(v);
                onDirtyChange(true);
              }}
              keyboardType="number-pad"
              icon={<BedDouble size={15} color="#6d4aff" accessible={false} />}
              compact
              editable={!locked}
              error={fieldErrors.total_beds}
            />
          </View>
          <View style={styles.col}>
            <WizardInput
              label="Available beds"
              value={availableBeds}
              onChangeText={(v) => {
                setAvailableBeds(v);
                onDirtyChange(true);
              }}
              keyboardType="number-pad"
              icon={<BedSingle size={15} color="#059669" accessible={false} />}
              compact
              editable={!locked}
              error={fieldErrors.available_beds}
            />
          </View>
        </View>

        <View style={styles.formActions}>
          <WizardActionButton
            label={editingRoomId ? 'Save room' : 'Add room'}
            onPress={() => void handleSaveRoom()}
            loading={saving || roomPending}
            disabled={locked || outdated || unlisted}
            icon={(color) =>
              editingRoomId ? (
                <Pencil size={15} color={color} accessible={false} />
              ) : (
                <Plus size={16} color={color} accessible={false} />
              )
            }
          />
          {editingRoomId ? (
            <WizardActionButton
              label="Cancel edit"
              variant="secondary"
              onPress={resetForm}
              disabled={saving || roomPending}
            />
          ) : null}
        </View>
      </WizardCard>

      <WizardActionButton
        label={
          activeRoomsCount > 0
            ? 'Continue to Amenities'
            : 'Skip for now (add active room before submit)'
        }
        variant={activeRoomsCount > 0 ? 'primary' : 'secondary'}
        onPress={onContinue}
        disabled={saving || roomPending}
        fullWidth
        iconPosition="right"
        icon={(color) => <ArrowRight size={17} color={color} accessible={false} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  innerStack: { gap: 10 },
  countPill: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  countText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: '#047857',
  },
  roomList: { gap: 10 },
  roomCard: {
    borderWidth: 1,
    borderColor: '#e8e6f2',
    backgroundColor: '#faf9fd',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  roomCardInactive: {
    opacity: 0.72,
    backgroundColor: '#f8fafc',
  },
  roomTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  roomIconWell: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#ede9fe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomTitleCol: {
    flex: 1,
    gap: 1,
  },
  roomTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    color: t.colors.navy,
  },
  roomDesc: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
  },
  rentCol: {
    alignItems: 'flex-end',
  },
  rentAmount: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.navy,
  },
  rentUnit: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.slate,
  },
  roomMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  roomMetaText: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusActive: { backgroundColor: '#dcfce7' },
  statusInactive: { backgroundColor: '#fef3c7' },
  statusText: { fontFamily: t.fonts.bold, fontSize: 11 },
  statusTextActive: { color: '#047857' },
  statusTextInactive: { color: '#b45309' },
  bedsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bedTrack: {
    flex: 1,
    height: 5,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
    overflow: 'hidden',
  },
  bedFill: {
    height: '100%',
    borderRadius: 999,
  },
  bedsText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: t.colors.slate,
  },
  chargesText: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    color: t.colors.slate,
  },
  roomActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e8e6f2',
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  col: {
    flex: 1,
  },
  formActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
