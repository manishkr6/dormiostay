import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  basicStepSchema,
  type OwnerPropertyDetail,
  type PropertyCreatePayload,
} from '../../../lib/owner-properties-api';
import { tokens as t } from '../../../theme';
import { Badge, Body, Button, Card, Input, Select, Textarea } from '../../ui';

export interface Step1BasicInfoProps {
  property: OwnerPropertyDetail | null;
  categories: ReadonlyArray<{ id: string; name: string }>;
  saving: boolean;
  disabled: boolean;
  serverError: string | null;
  serverFields: Record<string, string>;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (payload: PropertyCreatePayload) => Promise<boolean>;
}

export function Step1BasicInfo({
  property,
  categories,
  saving,
  disabled,
  serverError,
  serverFields,
  onDirtyChange,
  onSave,
}: Step1BasicInfoProps) {
  const [name, setName] = useState(property?.name ?? '');
  const [categoryId, setCategoryId] = useState(property?.category_id ?? categories[0]?.id ?? '');
  const [description, setDescription] = useState(property?.description ?? '');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const effectiveCategoryId = categoryId || categories[0]?.id || '';
  const selectedCategoryName =
    categories.find((c) => c.id === effectiveCategoryId)?.name ?? categories[0]?.name ?? '';

  const handleNameChange = (val: string) => {
    setName(val);
    onDirtyChange(true);
  };

  const handleCategoryChange = (label: string) => {
    const match = categories.find((c) => c.name === label);
    if (match) {
      setCategoryId(match.id);
      onDirtyChange(true);
    }
  };

  const handleDescriptionChange = (val: string) => {
    setDescription(val);
    onDirtyChange(true);
  };

  const handleSubmit = async () => {
    const parsed = basicStepSchema.safeParse({
      name,
      category_id: effectiveCategoryId,
      description: description.trim() ? description.trim() : null,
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
    const ok = await onSave(parsed.data);
    if (ok) {
      onDirtyChange(false);
    }
  };

  return (
    <Card>
      <View style={styles.section}>
        <Body muted>Start with your property name, category, and an optional description.</Body>

        {serverError ? <Badge label={serverError} tone="error" /> : null}

        <Input
          label="Property name"
          value={name}
          onChangeText={handleNameChange}
          placeholder="e.g., Sunrise Student Residency"
          editable={!disabled && !saving}
          error={fieldErrors.name ?? serverFields.name}
        />

        <Select
          label="Category"
          value={selectedCategoryName}
          options={categories.map((c) => c.name)}
          onChange={handleCategoryChange}
          disabled={disabled || saving || categories.length === 0}
          error={fieldErrors.category_id ?? serverFields.category_id}
        />

        <Textarea
          label="Description (optional)"
          value={description}
          onChangeText={handleDescriptionChange}
          placeholder="Describe room atmosphere, nearby colleges, and what makes your place comfortable."
          maxLength={4000}
          editable={!disabled && !saving}
          error={fieldErrors.description ?? serverFields.description}
        />

        <Button
          label={property ? 'Save & continue' : 'Create draft & continue'}
          onPress={handleSubmit}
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
