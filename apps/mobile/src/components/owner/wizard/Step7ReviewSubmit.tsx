import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  formatRupees,
  sharingLabel,
  type OwnerPropertyDetail,
} from '../../../lib/owner-properties-api';
import { tokens as t } from '../../../theme';
import { Badge, Body, Button, Card } from '../../ui';

export interface Step7ReviewSubmitProps {
  property: OwnerPropertyDetail;
  hasActiveCategory: boolean;
  hasActiveLocation: boolean;
  catalogsLoading: boolean;
  catalogsError: boolean;
  onRetryCatalogs: () => void;
  submitting: boolean;
  disabled: boolean;
  serverError: string | null;
  onJumpToStep: (stepIndex: number) => void;
  onSubmit: () => Promise<void>;
}

export function Step7ReviewSubmit({
  property,
  hasActiveCategory,
  hasActiveLocation,
  catalogsLoading,
  catalogsError,
  onRetryCatalogs,
  submitting,
  disabled,
  serverError,
  onJumpToStep,
  onSubmit,
}: Step7ReviewSubmitProps) {
  const hasBasic = property.name.trim().length >= 3 && hasActiveCategory;
  const hasLocation =
    property.location !== null &&
    hasActiveLocation &&
    property.location.private_full_address.trim().length >= 5 &&
    property.location.public_address_text.trim().length >= 3;
  const activeRooms = property.rooms.filter((r) => r.is_active);
  const hasRooms = activeRooms.length > 0;
  const hasHouseRules =
    property.gender_policy !== null &&
    property.food_policy !== null &&
    property.visitor_policy !== null &&
    property.smoking_policy !== null;
  const activeImages = property.images.filter((img) => img.is_active);
  const hasCover = activeImages.some((img) => img.is_cover);
  const allHaveAlt = activeImages.every((img) => img.alt_text.trim().length > 0);
  const hasPhotos = activeImages.length > 0 && hasCover && allHaveAlt;

  const canSubmit =
    !catalogsLoading &&
    !catalogsError &&
    hasBasic &&
    hasLocation &&
    hasRooms &&
    hasHouseRules &&
    hasPhotos;

  return (
    <View style={styles.section}>
      {property.review_notes ? (
        <Badge label={`Reviewer note: ${property.review_notes}`} tone="warning" />
      ) : null}

      {catalogsLoading ? (
        <Badge label="Verifying active category and location catalogs..." tone="info" />
      ) : null}

      {catalogsError ? (
        <Card>
          <View style={styles.section}>
            <Badge
              label="Could not verify active category and location catalogs. Retry before submitting."
              tone="error"
            />
            <Button label="Retry catalog check" variant="secondary" onPress={onRetryCatalogs} />
          </View>
        </Card>
      ) : null}

      {serverError ? <Badge label={serverError} tone="error" /> : null}

      <Card>
        <View style={styles.section}>
          <Body>Submission checklist</Body>

          <View style={styles.checkRow}>
            <Badge
              label={
                hasBasic
                  ? 'Property name & active category complete'
                  : 'Property name or active category unverified'
              }
              tone={hasBasic ? 'success' : 'warning'}
            />
            {!hasBasic ? (
              <Button label="Fix" variant="ghost" onPress={() => onJumpToStep(0)} />
            ) : null}
          </View>

          <View style={styles.checkRow}>
            <Badge
              label={
                hasLocation
                  ? 'Private & public address complete'
                  : 'Address, active location, or map pin unverified'
              }
              tone={hasLocation ? 'success' : 'warning'}
            />
            {!hasLocation ? (
              <Button label="Fix" variant="ghost" onPress={() => onJumpToStep(1)} />
            ) : null}
          </View>

          <View style={styles.checkRow}>
            <Badge
              label={
                hasRooms ? `${activeRooms.length} active room(s)` : 'Add at least 1 active room'
              }
              tone={hasRooms ? 'success' : 'warning'}
            />
            {!hasRooms ? (
              <Button label="Fix" variant="ghost" onPress={() => onJumpToStep(2)} />
            ) : null}
          </View>

          <View style={styles.checkRow}>
            <Badge
              label={
                hasHouseRules
                  ? 'House rules complete'
                  : 'Set gender, food, visitor, and smoking policies'
              }
              tone={hasHouseRules ? 'success' : 'warning'}
            />
            {!hasHouseRules ? (
              <Button label="Fix" variant="ghost" onPress={() => onJumpToStep(4)} />
            ) : null}
          </View>

          <View style={styles.checkRow}>
            <Badge
              label={
                hasPhotos
                  ? `${activeImages.length} active photo(s) with cover & alt text`
                  : activeImages.length === 0
                    ? 'Add at least 1 active photo'
                    : !hasCover
                      ? 'Select a cover photo'
                      : 'Add alt text for every active photo'
              }
              tone={hasPhotos ? 'success' : 'warning'}
            />
            {!hasPhotos ? (
              <Button label="Fix" variant="ghost" onPress={() => onJumpToStep(5)} />
            ) : null}
          </View>
        </View>
      </Card>

      <Card>
        <View style={styles.section}>
          <Body>Listing summary</Body>
          <Body muted>Name: {property.name}</Body>
          <Body muted>Public area: {property.location?.public_address_text ?? 'Not set'}</Body>
          <Body muted>
            Rooms:{' '}
            {activeRooms.length > 0
              ? activeRooms
                  .map((r) => `${sharingLabel(r.sharing_type)} (${formatRupees(r.monthly_rent)})`)
                  .join(', ')
              : 'None'}
          </Body>
          <Body muted>Amenities selected: {property.amenity_ids.length}</Body>
        </View>
      </Card>

      <Button
        label={submitting ? 'Submitting...' : 'Submit for review'}
        onPress={onSubmit}
        loading={submitting}
        disabled={disabled || submitting || !canSubmit}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: t.spacing.md },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing.sm,
    flexWrap: 'wrap',
  },
});
