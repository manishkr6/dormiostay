import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Cigarette,
  Clock,
  DoorOpen,
  ShieldCheck,
  Users,
  Utensils,
} from 'lucide-react-native';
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
import {
  WizardActionButton,
  WizardBanner,
  WizardCard,
  WizardInput,
  WizardOptionChips,
  WizardSectionHeader,
} from './wizard-ui';

const GENDER_OPTIONS: {
  value: GenderPolicy;
  label: string;
  iconBg: string;
  icon: React.ReactNode;
}[] = [
  {
    value: 'boys',
    label: 'Boys / Men',
    iconBg: '#dbeafe',
    icon: <Users size={14} color="#2563eb" accessible={false} />,
  },
  {
    value: 'girls',
    label: 'Girls / Women',
    iconBg: '#fce7f3',
    icon: <Users size={14} color="#db2777" accessible={false} />,
  },
  {
    value: 'coed',
    label: 'Co-ed',
    iconBg: '#ede9fe',
    icon: <Users size={14} color="#6d4aff" accessible={false} />,
  },
];

const FOOD_OPTIONS: {
  value: FoodPolicy;
  label: string;
  iconBg: string;
  icon: React.ReactNode;
}[] = [
  {
    value: 'included',
    label: 'Meals included',
    iconBg: '#dcfce7',
    icon: <Utensils size={14} color="#059669" accessible={false} />,
  },
  {
    value: 'optional',
    label: 'Meals optional',
    iconBg: '#fef3c7',
    icon: <Utensils size={14} color="#d97706" accessible={false} />,
  },
  {
    value: 'not_provided',
    label: 'Meals not provided',
    iconBg: '#f1f5f9',
    icon: <Ban size={14} color="#64748b" accessible={false} />,
  },
];

const VISITOR_OPTIONS: {
  value: VisitorPolicy;
  label: string;
  iconBg: string;
  icon: React.ReactNode;
}[] = [
  {
    value: 'allowed_daytime',
    label: 'Allowed daytime',
    iconBg: '#dcfce7',
    icon: <DoorOpen size={14} color="#059669" accessible={false} />,
  },
  {
    value: 'restricted',
    label: 'Restricted',
    iconBg: '#fef3c7',
    icon: <ShieldCheck size={14} color="#d97706" accessible={false} />,
  },
  {
    value: 'not_allowed',
    label: 'Not allowed',
    iconBg: '#ffe4e6',
    icon: <Ban size={14} color="#e11d48" accessible={false} />,
  },
];

const SMOKING_OPTIONS: {
  value: SmokingPolicy;
  label: string;
  iconBg: string;
  icon: React.ReactNode;
}[] = [
  {
    value: 'not_allowed',
    label: 'Not allowed',
    iconBg: '#dcfce7',
    icon: <CheckCircle2 size={14} color="#059669" accessible={false} />,
  },
  {
    value: 'designated_area',
    label: 'Designated area only',
    iconBg: '#fef3c7',
    icon: <Cigarette size={14} color="#d97706" accessible={false} />,
  },
  {
    value: 'allowed',
    label: 'Allowed',
    iconBg: '#ffe4e6',
    icon: <Cigarette size={14} color="#e11d48" accessible={false} />,
  },
];

const CURFEW_PRESETS = ['09:30 PM', '10:00 PM', '10:30 PM', '11:00 PM', 'No curfew'];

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

  const locked = disabled || saving;

  return (
    <View style={styles.container}>
      {serverError ? <WizardBanner tone="error" label={serverError} /> : null}

      <WizardCard>
        <WizardSectionHeader
          icon={<ShieldCheck size={18} color="#6d4aff" accessible={false} />}
          iconBg="#ede9fe"
          title="Eligibility & meals"
          subtitle="Help students know immediately if your stay fits them."
        />

        <WizardOptionChips
          label="Gender policy"
          value={genderPolicy}
          options={GENDER_OPTIONS}
          disabled={locked}
          error={fieldErrors.gender_policy ?? serverFields.gender_policy}
          onChange={(next) => {
            setGenderPolicy(next);
            onDirtyChange(true);
          }}
        />

        <WizardOptionChips
          label="Food policy"
          value={foodPolicy}
          options={FOOD_OPTIONS}
          disabled={locked}
          error={fieldErrors.food_policy ?? serverFields.food_policy}
          onChange={(next) => {
            setFoodPolicy(next);
            onDirtyChange(true);
          }}
        />
      </WizardCard>

      <WizardCard>
        <WizardSectionHeader
          icon={<Cigarette size={18} color="#d97706" accessible={false} />}
          iconBg="#fef3c7"
          title="Visitors & lifestyle"
          subtitle="Set clear expectations before students visit."
        />

        <WizardOptionChips
          label="Visitor policy"
          value={visitorPolicy}
          options={VISITOR_OPTIONS}
          disabled={locked}
          error={fieldErrors.visitor_policy ?? serverFields.visitor_policy}
          onChange={(next) => {
            setVisitorPolicy(next);
            onDirtyChange(true);
          }}
        />

        <WizardOptionChips
          label="Smoking policy"
          value={smokingPolicy}
          options={SMOKING_OPTIONS}
          disabled={locked}
          error={fieldErrors.smoking_policy ?? serverFields.smoking_policy}
          onChange={(next) => {
            setSmokingPolicy(next);
            onDirtyChange(true);
          }}
        />
      </WizardCard>

      <WizardCard>
        <WizardSectionHeader
          icon={<Clock size={18} color="#2563eb" accessible={false} />}
          iconBg="#dbeafe"
          title="Gate timing"
          subtitle="Tap a quick preset or enter your exact curfew."
        />

        <WizardInput
          label="Curfew / gate closing time (optional)"
          value={curfewTime}
          onChangeText={(v) => {
            setCurfewTime(v);
            onDirtyChange(true);
          }}
          placeholder="e.g., 10:30 PM or No curfew"
          icon={<Clock size={16} color="#2563eb" accessible={false} />}
          maxLength={32}
          editable={!locked}
          error={fieldErrors.curfew_time ?? serverFields.curfew_time}
        />

        <View style={styles.presetRow}>
          {CURFEW_PRESETS.map((preset) => {
            const active = curfewTime.trim().toLowerCase() === preset.toLowerCase();
            return (
              <Pressable
                key={preset}
                accessibilityRole="button"
                accessibilityLabel={`Set curfew ${preset}`}
                disabled={locked}
                onPress={() => {
                  setCurfewTime(preset);
                  onDirtyChange(true);
                }}
                style={[styles.presetChip, active && styles.presetChipActive]}
              >
                <Text style={[styles.presetText, active && styles.presetTextActive]}>{preset}</Text>
              </Pressable>
            );
          })}
        </View>
      </WizardCard>

      <WizardActionButton
        label="Save rules & continue"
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
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  presetChipActive: {
    backgroundColor: '#ede9fe',
    borderColor: t.colors.violet,
  },
  presetText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.navy,
  },
  presetTextActive: {
    color: t.colors.violet,
  },
});
