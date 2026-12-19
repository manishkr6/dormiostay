import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  houseRulesSchema,
  type FoodPolicy,
  type GenderPolicy,
  type OwnerPropertyDetail,
  type PropertyHouseRulesPayload,
  type SmokingPolicy,
  type VisitorPolicy,
} from '../../../lib/owner-properties-api';
import { tokens as t } from '../../../theme';
import { Badge, Body, Button, Card, Input, Select } from '../../ui';

const GENDER_OPTIONS: { value: GenderPolicy; label: string }[] = [
  { value: 'boys', label: 'Boys / Men' },
  { value: 'girls', label: 'Girls / Women' },
  { value: 'coed', label: 'Co-ed' },
];

const FOOD_OPTIONS: { value: FoodPolicy; label: string }[] = [
  { value: 'included', label: 'Meals included' },
  { value: 'optional', label: 'Meals optional' },
  { value: 'not_provided', label: 'Meals not provided' },
];

const VISITOR_OPTIONS: { value: VisitorPolicy; label: string }[] = [
  { value: 'allowed_daytime', label: 'Allowed daytime' },
  { value: 'restricted', label: 'Restricted' },
  { value: 'not_allowed', label: 'Not allowed' },
];

const SMOKING_OPTIONS: { value: SmokingPolicy; label: string }[] = [
  { value: 'not_allowed', label: 'Not allowed' },
  { value: 'designated_area', label: 'Designated area only' },
  { value: 'allowed', label: 'Allowed' },
];

export interface Step5HouseRulesProps {
  property: OwnerPropertyDetail;
  saving: boolean;
  disabled: boolean;
  serverError: string | null;
  serverFields: Record<string, string>;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (payload: PropertyHouseRulesPayload) => Promise<boolean>;
}

export function Step5HouseRules({
  property,
  saving,
  disabled,
  serverError,
  serverFields,
  onDirtyChange,
  onSave,
}: Step5HouseRulesProps) {
  const [genderPolicy, setGenderPolicy] = useState<GenderPolicy>(property.gender_policy ?? 'coed');
  const [foodPolicy, setFoodPolicy] = useState<FoodPolicy>(property.food_policy ?? 'included');
  const [visitorPolicy, setVisitorPolicy] = useState<VisitorPolicy>(
    property.visitor_policy ?? 'allowed_daytime',
  );
  const [smokingPolicy, setSmokingPolicy] = useState<SmokingPolicy>(
    property.smoking_policy ?? 'not_allowed',
  );
  const [curfewTime, setCurfewTime] = useState(property.curfew_time ?? '');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const handleSubmit = async () => {
    const parsed = houseRulesSchema.safeParse({
      gender_policy: genderPolicy,
      food_policy: foodPolicy,
      visitor_policy: visitorPolicy,
      smoking_policy: smokingPolicy,
      curfew_time: curfewTime.trim() ? curfewTime.trim() : null,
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
        <Body muted>
          Set resident eligibility, meal policy, visitor rules, smoking policy, and curfew.
        </Body>
        {serverError ? <Badge label={serverError} tone="error" /> : null}

        <Select
          label="Gender policy"
          value={GENDER_OPTIONS.find((o) => o.value === genderPolicy)?.label ?? 'Co-ed'}
          options={GENDER_OPTIONS.map((o) => o.label)}
          onChange={(label) => {
            const match = GENDER_OPTIONS.find((o) => o.label === label);
            if (match) {
              setGenderPolicy(match.value);
              onDirtyChange(true);
            }
          }}
          disabled={disabled || saving}
          error={fieldErrors.gender_policy ?? serverFields.gender_policy}
        />

        <Select
          label="Food policy"
          value={FOOD_OPTIONS.find((o) => o.value === foodPolicy)?.label ?? 'Meals included'}
          options={FOOD_OPTIONS.map((o) => o.label)}
          onChange={(label) => {
            const match = FOOD_OPTIONS.find((o) => o.label === label);
            if (match) {
              setFoodPolicy(match.value);
              onDirtyChange(true);
            }
          }}
          disabled={disabled || saving}
          error={fieldErrors.food_policy ?? serverFields.food_policy}
        />

        <Select
          label="Visitor policy"
          value={VISITOR_OPTIONS.find((o) => o.value === visitorPolicy)?.label ?? 'Allowed daytime'}
          options={VISITOR_OPTIONS.map((o) => o.label)}
          onChange={(label) => {
            const match = VISITOR_OPTIONS.find((o) => o.label === label);
            if (match) {
              setVisitorPolicy(match.value);
              onDirtyChange(true);
            }
          }}
          disabled={disabled || saving}
          error={fieldErrors.visitor_policy ?? serverFields.visitor_policy}
        />

        <Select
          label="Smoking policy"
          value={SMOKING_OPTIONS.find((o) => o.value === smokingPolicy)?.label ?? 'Not allowed'}
          options={SMOKING_OPTIONS.map((o) => o.label)}
          onChange={(label) => {
            const match = SMOKING_OPTIONS.find((o) => o.label === label);
            if (match) {
              setSmokingPolicy(match.value);
              onDirtyChange(true);
            }
          }}
          disabled={disabled || saving}
          error={fieldErrors.smoking_policy ?? serverFields.smoking_policy}
        />

        <Input
          label="Curfew / gate closing time (optional)"
          value={curfewTime}
          onChangeText={(v) => {
            setCurfewTime(v);
            onDirtyChange(true);
          }}
          placeholder="e.g., 10:30 PM or No curfew"
          maxLength={32}
          editable={!disabled && !saving}
          error={fieldErrors.curfew_time ?? serverFields.curfew_time}
        />

        <Button
          label="Save rules & continue"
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
