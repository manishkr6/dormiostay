import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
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
import { Badge, Body, Button, Card, Input, Select } from '../../ui';

const SHARING_OPTIONS: { value: SharingType; label: string }[] = [
  { value: 'single', label: 'Single' },
  { value: 'double', label: 'Double' },
  { value: 'triple', label: 'Triple' },
  { value: 'four', label: 'Four-sharing' },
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
  // The room exactly as it was loaded into the form.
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

    // This endpoint takes no concurrency token. Leaving out a bed count the Owner did not change
    // keeps the server's current one instead of overwriting it with this form's older copy.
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

  const selectedSharingLabel = SHARING_OPTIONS.find((s) => s.value === sharing)?.label ?? 'Double';
  const activeRoomsCount = property.rooms.filter((r) => r.is_active).length;
  const latestRoom = property.rooms.find(
    (r) => editingRoomId !== null && isSameId(r.id, editingRoomId),
  );
  const outdated =
    !submitting &&
    loadedRoom !== null &&
    latestRoom !== undefined &&
    latestRoom.updated_at !== loadedRoom.updated_at;
  // Never save a room that the listing does not show.
  const unlisted = editingRoomId !== null && latestRoom === undefined;
  const locked = disabled || saving || submitting || roomPending || Boolean(roomUncertainMessage);

  return (
    <View style={styles.section}>
      <Card>
        <View style={styles.section}>
          <Body muted>
            Add at least one active room configuration before submitting your listing.
          </Body>
          {serverError ? <Badge label={serverError} tone="error" /> : null}
          {roomPending && !roomUncertainMessage ? (
            <Badge label="Saving room configuration..." tone="info" />
          ) : null}
          {roomUncertainMessage ? (
            <View style={styles.section}>
              <Badge label={roomUncertainMessage} tone="warning" />
              <Button
                label="Refresh rooms from server"
                variant="secondary"
                onPress={onRefreshProperty}
                disabled={saving}
              />
            </View>
          ) : null}

          {property.rooms.length === 0 ? (
            <Badge label="No room configurations added yet." tone="info" />
          ) : (
            property.rooms.map((room) => (
              <View key={room.id} style={styles.roomRow}>
                <View style={styles.roomInfo}>
                  <Body>
                    {sharingLabel(room.sharing_type)}
                    {room.description ? ` · ${room.description}` : ''}
                  </Body>
                  <Body muted>
                    {formatRupees(room.monthly_rent)}/month · Deposit{' '}
                    {formatRupees(room.security_deposit)} · {room.available_beds}/{room.total_beds}{' '}
                    beds available
                  </Body>
                  {room.additional_charges ? (
                    <Body muted>Charges: {room.additional_charges}</Body>
                  ) : null}
                  <View style={styles.badgeRow}>
                    <Badge
                      label={room.is_active ? 'Active' : 'Inactive'}
                      tone={room.is_active ? 'success' : 'warning'}
                    />
                  </View>
                </View>
                <View style={styles.roomActions}>
                  <Button
                    label="Edit"
                    variant="secondary"
                    onPress={() => loadRoomIntoForm(room)}
                    disabled={locked}
                  />
                  {room.is_active ? (
                    <Button
                      label="Deactivate"
                      variant="destructive"
                      onPress={() => void onDeactivateRoom(room.id)}
                      disabled={locked}
                    />
                  ) : null}
                </View>
              </View>
            ))
          )}
        </View>
      </Card>

      <Card>
        <View style={styles.section}>
          <Body>{editingRoomId ? 'Edit room configuration' : 'Add a room configuration'}</Body>
          {outdated ? (
            <View style={styles.section} accessibilityLiveRegion="polite">
              <Badge
                label={`This room changed since you opened it: ${latestRoom.available_beds} of ${latestRoom.total_beds} beds are available now. Load the latest details before saving. This replaces what you entered.`}
                tone="warning"
              />
              <Button
                label="Load latest details"
                variant="secondary"
                onPress={() => loadRoomIntoForm(latestRoom)}
                disabled={locked}
              />
            </View>
          ) : null}

          <Select
            label="Sharing type"
            value={selectedSharingLabel}
            options={SHARING_OPTIONS.map((o) => o.label)}
            onChange={(opt) => {
              const match = SHARING_OPTIONS.find((o) => o.label === opt);
              if (match) {
                setSharing(match.value);
                onDirtyChange(true);
              }
            }}
            disabled={locked}
          />

          <Input
            label="Room description (optional)"
            value={description}
            onChangeText={(v) => {
              setDescription(v);
              onDirtyChange(true);
            }}
            placeholder="e.g., Balcony Twin with study desk"
            editable={!locked}
            error={fieldErrors.description}
          />

          <Input
            label="Monthly rent (₹)"
            value={monthlyRent}
            onChangeText={(v) => {
              setMonthlyRent(v);
              onDirtyChange(true);
            }}
            keyboardType="number-pad"
            placeholder="e.g., 9500"
            editable={!locked}
            error={fieldErrors.monthly_rent}
          />

          <Input
            label="Security deposit (₹)"
            value={securityDeposit}
            onChangeText={(v) => {
              setSecurityDeposit(v);
              onDirtyChange(true);
            }}
            keyboardType="number-pad"
            placeholder="e.g., 10000"
            editable={!locked}
            error={fieldErrors.security_deposit}
          />

          <Input
            label="Additional charges (optional)"
            value={additionalCharges}
            onChangeText={(v) => {
              setAdditionalCharges(v);
              onDirtyChange(true);
            }}
            placeholder="e.g., Electricity as per sub-meter"
            editable={!locked}
            error={fieldErrors.additional_charges}
          />

          <Input
            label="Total beds"
            value={totalBeds}
            onChangeText={(v) => {
              setTotalBeds(v);
              onDirtyChange(true);
            }}
            keyboardType="number-pad"
            editable={!locked}
            error={fieldErrors.total_beds}
          />

          <Input
            label="Available beds"
            value={availableBeds}
            onChangeText={(v) => {
              setAvailableBeds(v);
              onDirtyChange(true);
            }}
            keyboardType="number-pad"
            editable={!locked}
            error={fieldErrors.available_beds}
          />

          <View style={styles.roomActions}>
            <Button
              label={editingRoomId ? 'Save room' : 'Add room'}
              onPress={handleSaveRoom}
              loading={saving || roomPending}
              disabled={locked || outdated || unlisted}
            />
            {editingRoomId ? (
              <Button
                label="Cancel edit"
                variant="secondary"
                onPress={resetForm}
                disabled={saving || roomPending}
              />
            ) : null}
          </View>
        </View>
      </Card>

      <Button
        label={
          activeRoomsCount > 0
            ? 'Continue to Amenities'
            : 'Skip for now (add active room before submit)'
        }
        variant={activeRoomsCount > 0 ? 'primary' : 'secondary'}
        onPress={onContinue}
        disabled={saving || roomPending}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: t.spacing.md },
  roomRow: {
    borderWidth: 1,
    borderColor: t.colors.border,
    borderRadius: t.radius.control,
    padding: t.spacing.md,
    gap: t.spacing.sm,
  },
  roomInfo: { gap: t.spacing.xs },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm },
  roomActions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm },
});
