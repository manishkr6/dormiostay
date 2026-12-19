import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { PublicAmenity } from '../../../lib/master-data-api';
import type { OwnerPropertyDetail } from '../../../lib/owner-properties-api';
import { tokens as t } from '../../../theme';
import { Badge, Body, Button, Card, Checkbox } from '../../ui';

export interface Step4AmenitiesProps {
  property: OwnerPropertyDetail;
  amenities: PublicAmenity[];
  saving: boolean;
  disabled: boolean;
  serverError: string | null;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (amenityIds: string[]) => Promise<boolean>;
}

export function Step4Amenities({
  property,
  amenities,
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

  const handleSave = async () => {
    const ok = await onSave(selectedIds);
    if (ok) {
      onDirtyChange(false);
    }
  };

  return (
    <Card>
      <View style={styles.section}>
        <Body muted>Select all amenities available to residents.</Body>
        {serverError ? <Badge label={serverError} tone="error" /> : null}

        {amenities.length === 0 ? (
          <Badge label="No amenities catalog loaded." tone="info" />
        ) : (
          amenities.map((amenity) => (
            <Checkbox
              key={amenity.id}
              label={amenity.name}
              value={selectedIds.includes(amenity.id)}
              onChange={() => toggleAmenity(amenity.id)}
              disabled={disabled || saving}
            />
          ))
        )}

        <Button
          label="Save amenities & continue"
          onPress={handleSave}
          loading={saving}
          disabled={disabled || saving}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: t.spacing.md },
});
