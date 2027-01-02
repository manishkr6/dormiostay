import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AlertCircle,
  BedDouble,
  Building2,
  CheckCircle2,
  MapPin,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react-native';
import {
  formatRupees,
  sharingLabel,
  type OwnerPropertyDetail,
} from '../../../lib/owner-properties-api';
import { tokens as t } from '../../../theme';
import { WizardActionButton, WizardBanner, WizardCard, WizardSectionHeader } from './wizard-ui';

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

  const checks = [
    {
      key: 'basic',
      ok: hasBasic,
      step: 0,
      label: hasBasic
        ? 'Property name & active category complete'
        : 'Property name or active category unverified',
    },
    {
      key: 'location',
      ok: hasLocation,
      step: 1,
      label: hasLocation
        ? 'Private & public address complete'
        : 'Address, active location, or map pin unverified',
    },
    {
      key: 'rooms',
      ok: hasRooms,
      step: 2,
      label: hasRooms ? `${activeRooms.length} active room(s)` : 'Add at least 1 active room',
    },
    {
      key: 'rules',
      ok: hasHouseRules,
      step: 4,
      label: hasHouseRules
        ? 'House rules complete'
        : 'Set gender, food, visitor, and smoking policies',
    },
    {
      key: 'photos',
      ok: hasPhotos,
      step: 5,
      label: hasPhotos
        ? `${activeImages.length} active photo(s) with cover & alt text`
        : activeImages.length === 0
          ? 'Add at least 1 active photo'
          : !hasCover
            ? 'Select a cover photo'
            : 'Add alt text for every active photo',
    },
  ];

  const completedCount = checks.filter((c) => c.ok).length;
  const canSubmit = !catalogsLoading && !catalogsError && completedCount === checks.length;
  const progressPct = Math.round((completedCount / checks.length) * 100);

  return (
    <View style={styles.container}>
      {property.review_notes ? (
        <WizardBanner tone="warning" label={`Reviewer note: ${property.review_notes}`} />
      ) : null}

      {catalogsLoading ? (
        <WizardBanner tone="info" label="Verifying active category and location catalogs..." />
      ) : null}

      {catalogsError ? (
        <WizardCard>
          <WizardBanner
            tone="error"
            label="Could not verify active category and location catalogs. Retry before submitting."
          />
          <WizardActionButton
            label="Retry catalog check"
            variant="secondary"
            onPress={onRetryCatalogs}
            icon={(color) => <RefreshCw size={15} color={color} accessible={false} />}
          />
        </WizardCard>
      ) : null}

      {serverError ? <WizardBanner tone="error" label={serverError} /> : null}

      {/* Readiness progress card */}
      <WizardCard>
        <View style={styles.readinessTop}>
          <View style={styles.readinessTextCol}>
            <Text style={styles.readinessTitle}>
              {canSubmit ? 'Ready to submit!' : 'Almost ready'}
            </Text>
            <Text style={styles.readinessSub}>
              {completedCount} of {checks.length} submission checks complete
            </Text>
          </View>
          <View
            style={[
              styles.readinessBadge,
              canSubmit ? styles.readinessBadgeOk : styles.readinessBadgePending,
            ]}
          >
            <Text
              style={[
                styles.readinessBadgeText,
                canSubmit ? styles.readinessTextOk : styles.readinessTextPending,
              ]}
            >
              {progressPct}%
            </Text>
          </View>
        </View>
        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${progressPct}%`,
                backgroundColor: canSubmit ? '#10b981' : '#f59e0b',
              },
            ]}
          />
        </View>
      </WizardCard>

      {/* Submission checklist */}
      <WizardCard>
        <WizardSectionHeader
          icon={
            <CheckCircle2 size={18} color={canSubmit ? '#059669' : '#d97706'} accessible={false} />
          }
          iconBg={canSubmit ? '#dcfce7' : '#fef3c7'}
          title="Submission checklist"
          subtitle="Tap Fix on any incomplete item to jump straight there."
        />

        <View style={styles.checkList}>
          {checks.map((item) => (
            <View
              key={item.key}
              style={[styles.checkRow, item.ok ? styles.checkRowOk : styles.checkRowWarn]}
            >
              {item.ok ? (
                <CheckCircle2 size={17} color="#059669" accessible={false} />
              ) : (
                <AlertCircle size={17} color="#d97706" accessible={false} />
              )}
              <Text
                style={[styles.checkLabel, item.ok ? styles.checkLabelOk : styles.checkLabelWarn]}
              >
                {item.label}
              </Text>
              {!item.ok ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fix"
                  onPress={() => onJumpToStep(item.step)}
                  style={styles.fixPill}
                >
                  <Text style={styles.fixText}>Fix</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      </WizardCard>

      {/* Listing summary */}
      <WizardCard>
        <WizardSectionHeader
          icon={<Building2 size={18} color={t.colors.violet} accessible={false} />}
          title="Listing summary"
          subtitle="Double-check how your listing reads before sending for review."
        />

        <View style={styles.summaryList}>
          <View style={styles.summaryRow}>
            <View style={[styles.summaryIconWell, { backgroundColor: '#ede9fe' }]}>
              <Building2 size={15} color="#6d4aff" accessible={false} />
            </View>
            <Text style={styles.summaryText}>Name: {property.name}</Text>
          </View>
          <View style={styles.summaryRow}>
            <View style={[styles.summaryIconWell, { backgroundColor: '#dbeafe' }]}>
              <MapPin size={15} color="#2563eb" accessible={false} />
            </View>
            <Text style={styles.summaryText}>
              Public area: {property.location?.public_address_text ?? 'Not set'}
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <View style={[styles.summaryIconWell, { backgroundColor: '#dcfce7' }]}>
              <BedDouble size={15} color="#059669" accessible={false} />
            </View>
            <Text style={styles.summaryText}>
              Rooms:{' '}
              {activeRooms.length > 0
                ? activeRooms
                    .map((r) => `${sharingLabel(r.sharing_type)} (${formatRupees(r.monthly_rent)})`)
                    .join(', ')
                : 'None'}
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <View style={[styles.summaryIconWell, { backgroundColor: '#fef3c7' }]}>
              <Sparkles size={15} color="#d97706" accessible={false} />
            </View>
            <Text style={styles.summaryText}>
              Amenities selected: {property.amenity_ids.length}
            </Text>
          </View>
        </View>
      </WizardCard>

      <WizardActionButton
        label={submitting ? 'Submitting...' : 'Submit for review'}
        onPress={() => void onSubmit()}
        loading={submitting}
        disabled={disabled || submitting || !canSubmit}
        fullWidth
        icon={(color) => <Send size={16} color={color} accessible={false} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  readinessTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  readinessTextCol: {
    flex: 1,
    gap: 2,
  },
  readinessTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    color: t.colors.navy,
  },
  readinessSub: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    color: t.colors.slate,
  },
  readinessBadge: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  readinessBadgeOk: { backgroundColor: '#dcfce7' },
  readinessBadgePending: { backgroundColor: '#fef3c7' },
  readinessBadgeText: { fontFamily: t.fonts.bold, fontSize: 13 },
  readinessTextOk: { color: '#047857' },
  readinessTextPending: { color: '#b45309' },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    backgroundColor: '#eef0f8',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  checkList: { gap: 8 },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  checkRowOk: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  checkRowWarn: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  checkLabel: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
  },
  checkLabelOk: { color: '#166534' },
  checkLabelWarn: { color: '#92400e' },
  fixPill: {
    backgroundColor: '#ede9fe',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  fixText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.violet,
  },
  summaryList: { gap: 10 },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  summaryIconWell: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: t.colors.navy,
  },
});
