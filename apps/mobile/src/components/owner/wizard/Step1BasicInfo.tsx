import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  ArrowRight,
  BedDouble,
  Building2,
  FileText,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react-native';
import {
  basicStepSchema,
  type OwnerPropertyDetail,
  type PropertyCreatePayload,
} from '../../../lib/owner-properties-api';
import {
  WizardActionButton,
  WizardBanner,
  WizardCard,
  WizardInput,
  WizardOptionChips,
  WizardSectionHeader,
  WizardTextarea,
} from './wizard-ui';

export interface Step1BasicInfoProps {
  property: OwnerPropertyDetail | null;
  categories: ReadonlyArray<{ id: string; name: string }>;
  categoriesLoading?: boolean;
  categoriesError?: boolean;
  onRetryCategories?: () => void;
  saving: boolean;
  disabled: boolean;
  serverError: string | null;
  serverFields: Record<string, string>;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (payload: PropertyCreatePayload) => Promise<boolean>;
}

function getCategoryVisual(name: string): { icon: React.ReactNode; iconBg: string } {
  const lower = name.toLowerCase();
  if (lower.includes('boys') || lower.includes('men')) {
    return {
      icon: <Building2 size={15} color="#2563eb" accessible={false} />,
      iconBg: '#dbeafe',
    };
  }
  if (lower.includes('girls') || lower.includes('women')) {
    return {
      icon: <Building2 size={15} color="#db2777" accessible={false} />,
      iconBg: '#fce7f3',
    };
  }
  if (lower.includes('co-living') || lower.includes('coed')) {
    return {
      icon: <Users size={15} color="#6d4aff" accessible={false} />,
      iconBg: '#ede9fe',
    };
  }
  if (lower.includes('hostel')) {
    return {
      icon: <BedDouble size={15} color="#d97706" accessible={false} />,
      iconBg: '#fef3c7',
    };
  }
  return {
    icon: <Sparkles size={15} color="#059669" accessible={false} />,
    iconBg: '#dcfce7',
  };
}

export function Step1BasicInfo({
  property,
  categories,
  categoriesLoading = false,
  categoriesError = false,
  onRetryCategories,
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

  const locked = disabled || saving;

  return (
    <View style={styles.container}>
      <WizardCard>
        <WizardSectionHeader
          icon={<FileText size={18} color="#6d4aff" accessible={false} />}
          iconBg="#ede9fe"
          title="Basic details"
          subtitle="Start with your PG name, category, and a short student-friendly overview."
        />

        {serverError ? <WizardBanner tone="error" label={serverError} /> : null}

        <WizardInput
          label="Property name"
          value={name}
          onChangeText={(val) => {
            setName(val);
            onDirtyChange(true);
          }}
          placeholder="e.g., Sunrise Student Residency"
          icon={<Building2 size={17} color="#6d4aff" accessible={false} />}
          editable={!locked}
          error={fieldErrors.name ?? serverFields.name}
        />

        {categories.length > 0 ? (
          <WizardOptionChips
            label="Category"
            value={effectiveCategoryId}
            columns={2}
            options={categories.map((c) => {
              const visual = getCategoryVisual(c.name);
              return {
                value: c.id,
                label: c.name,
                icon: visual.icon,
                iconBg: visual.iconBg,
              };
            })}
            disabled={locked}
            error={fieldErrors.category_id ?? serverFields.category_id}
            onChange={(nextId) => {
              setCategoryId(nextId);
              onDirtyChange(true);
            }}
          />
        ) : categoriesLoading ? (
          <WizardBanner tone="info" label="Loading property categories..." />
        ) : (
          <View style={styles.retryWrap}>
            <WizardBanner
              tone={categoriesError ? 'error' : 'warning'}
              label={
                categoriesError
                  ? 'Could not load property categories. Tap Retry to try again.'
                  : 'Property categories are unavailable right now.'
              }
            />
            {onRetryCategories ? (
              <WizardActionButton
                label="Retry categories"
                variant="tint"
                onPress={onRetryCategories}
                icon={(color) => <RefreshCw size={14} color={color} accessible={false} />}
              />
            ) : null}
          </View>
        )}

        <WizardTextarea
          label="Description (optional)"
          value={description}
          onChangeText={(val) => {
            setDescription(val);
            onDirtyChange(true);
          }}
          placeholder="Describe room atmosphere, nearby colleges, and what makes your place comfortable."
          maxLength={4000}
          editable={!locked}
          error={fieldErrors.description ?? serverFields.description}
        />
      </WizardCard>

      <WizardActionButton
        label={property ? 'Save & continue' : 'Create draft & continue'}
        onPress={() => void handleSubmit()}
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
});
