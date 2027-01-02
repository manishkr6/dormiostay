import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowRight, Check, RefreshCw, Sparkles } from 'lucide-react-native';
import type { PublicAmenity } from '../../../lib/master-data-api';
import type { OwnerPropertyDetail } from '../../../lib/owner-properties-api';
import { tokens as t } from '../../../theme';
import {
  getAmenityVisual,
  pairItems,
  WizardActionButton,
  WizardBanner,
  WizardCard,
  WizardSectionHeader,
} from './wizard-ui';

export interface Step4AmenitiesProps {
  property: OwnerPropertyDetail;
  amenities: PublicAmenity[];
  amenitiesLoading?: boolean;
  amenitiesError?: boolean;
  onRetryAmenities?: () => void;
  saving: boolean;
  disabled: boolean;
  serverError: string | null;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (amenityIds: string[]) => Promise<boolean>;
}

export function Step4Amenities({
  property,
  amenities,
  amenitiesLoading = false,
  amenitiesError = false,
  onRetryAmenities,
  saving,
  disabled,
  serverError,
  onDirtyChange,
  onSave,
}: Step4AmenitiesProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(property.amenity_ids);

  const toggleAmenity = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    onDirtyChange(true);
  };

  const allSelected = amenities.length > 0 && selectedIds.length === amenities.length;
  const toggleAll = () => {
    setSelectedIds(allSelected ? [] : amenities.map((a) => a.id));
    onDirtyChange(true);
  };

  const handleSave = async () => {
    const ok = await onSave(selectedIds);
    if (ok) {
      onDirtyChange(false);
    }
  };

  const locked = disabled || saving;

  const renderTile = (amenity: PublicAmenity) => {
    const selected = selectedIds.includes(amenity.id);
    const visual = getAmenityVisual(amenity.name);
    return (
      <Pressable
        key={amenity.id}
        accessibilityRole="checkbox"
        accessibilityLabel={amenity.name}
        accessibilityState={{ checked: selected, disabled: locked }}
        disabled={locked}
        onPress={() => toggleAmenity(amenity.id)}
        style={[styles.tile, selected && styles.tileSelected, locked && styles.tileDisabled]}
      >
        <View style={[styles.tileIconWell, { backgroundColor: visual.bg }]}>
          {visual.renderIcon(visual.fg, 19)}
        </View>
        <Text style={[styles.tileLabel, selected && styles.tileLabelSelected]} numberOfLines={2}>
          {amenity.name}
        </Text>
        <View style={[styles.checkCircle, selected && styles.checkCircleActive]}>
          {selected ? <Check size={12} color="#ffffff" strokeWidth={3} accessible={false} /> : null}
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      <WizardCard>
        <WizardSectionHeader
          icon={<Sparkles size={18} color={t.colors.violet} accessible={false} />}
          title="Amenities"
          subtitle="Tap every facility included for your residents."
          right={
            <View style={styles.countPill}>
              <Text style={styles.countText}>{selectedIds.length} selected</Text>
            </View>
          }
        />

        {serverError ? <WizardBanner tone="error" label={serverError} /> : null}

        {amenities.length > 1 ? (
          <View style={styles.quickRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={allSelected ? 'Clear all amenities' : 'Select all amenities'}
              disabled={locked}
              onPress={toggleAll}
              style={styles.quickLink}
            >
              <Text style={styles.quickLinkText}>{allSelected ? 'Clear all' : 'Select all'}</Text>
            </Pressable>
          </View>
        ) : null}

        {amenities.length > 0 ? (
          <View style={styles.gridRows}>
            {pairItems(amenities).map(([left, right]) => (
              <View key={left.id} style={styles.gridRow}>
                {renderTile(left)}
                {right ? renderTile(right) : <View style={styles.gridSpacer} />}
              </View>
            ))}
          </View>
        ) : amenitiesLoading ? (
          <WizardBanner tone="info" label="Loading amenities catalog..." />
        ) : (
          <View style={styles.retryWrap}>
            <WizardBanner
              tone={amenitiesError ? 'error' : 'info'}
              label={
                amenitiesError
                  ? 'Could not load amenities catalog. Tap Retry to try again.'
                  : 'No amenities catalog loaded.'
              }
            />
            {onRetryAmenities ? (
              <WizardActionButton
                label="Retry amenities"
                variant="tint"
                onPress={onRetryAmenities}
                icon={(color) => <RefreshCw size={14} color={color} accessible={false} />}
              />
            ) : null}
          </View>
        )}
      </WizardCard>

      <WizardActionButton
        label="Save amenities & continue"
        onPress={() => void handleSave()}
        loading={saving}
        disabled={locked}
        fullWidth
        iconPosition="right"
        icon={(color) => <ArrowRight size={17} color={color} accessible={false} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  retryWrap: { gap: 8 },
  countPill: {
    backgroundColor: '#ede9fe',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  countText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: t.colors.violet,
  },
  quickRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: -6,
  },
  quickLink: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  quickLinkText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.violet,
  },
  gridRows: {
    gap: 10,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  gridSpacer: {
    flex: 1,
  },
  tile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    padding: 11,
    minHeight: 58,
    borderRadius: 14,
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e8e6f2',
  },
  tileSelected: {
    backgroundColor: '#f5f3ff',
    borderColor: t.colors.violet,
  },
  tileDisabled: {
    opacity: 0.55,
  },
  tileIconWell: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.navy,
  },
  tileLabelSelected: {
    color: t.colors.indigo,
  },
  checkCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  checkCircleActive: {
    backgroundColor: t.colors.violet,
    borderColor: t.colors.violet,
  },
});
