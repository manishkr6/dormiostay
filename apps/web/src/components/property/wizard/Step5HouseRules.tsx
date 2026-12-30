import {
  Check,
  CigaretteOff,
  Clock,
  DoorOpen,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { Input } from '../../ui/input';
import type {
  FoodPolicy,
  GenderPolicy,
  SmokingPolicy,
  VisitorPolicy,
} from '../../../lib/properties-api';
import {
  FOOD_POLICY_OPTIONS,
  GENDER_POLICY_OPTIONS,
  SMOKING_POLICY_OPTIONS,
  VISITOR_POLICY_OPTIONS,
} from '../../../lib/property-policy-labels';
import { cn } from '../../../lib/utils';

export interface Step5RulesValues {
  gender_policy: GenderPolicy | null;
  food_policy: FoodPolicy | null;
  visitor_policy: VisitorPolicy | null;
  smoking_policy: SmokingPolicy | null;
  curfew_time: string;
}

export interface Step5HouseRulesProps {
  values: Step5RulesValues;
  onChange: (next: Step5RulesValues) => void;
  errors: Partial<Record<keyof Step5RulesValues, string>>;
  disabled?: boolean;
}

function PolicyRadioGroup<T extends string>({
  name,
  legend,
  icon: Icon,
  accent,
  options,
  value,
  onSelect,
  disabled,
}: {
  name: string;
  legend: string;
  icon: typeof Users;
  accent: {
    badge: string;
    activeBorder: string;
    activeBg: string;
    activeText: string;
    checkBg: string;
    ring: string;
  };
  options: readonly { value: T; label: string; hint?: string }[];
  value: T | null;
  onSelect: (next: T | null) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="relative space-y-2.5">
      {/* A direct child of the fieldset, or the group has no accessible name. */}
      <legend className="flex items-center gap-2 text-sm font-semibold text-[#1E1B4B]">
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex h-6 w-6 items-center justify-center rounded-lg text-white shadow-xs',
            accent.badge,
          )}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span>{legend}</span>
      </legend>
      {/* The fieldset's positioning area starts below the legend, so this moves up beside it. */}
      {value !== null ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onSelect(null)}
          className="absolute -top-7 right-0 text-xs font-semibold text-[#64748B] underline hover:text-[#1E1B4B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
        >
          Clear
        </button>
      ) : null}
      <div className="grid gap-2.5 sm:grid-cols-3">
        {options.map((opt) => {
          const selected = value === opt.value;
          return (
            <label
              key={opt.value}
              className={cn(
                'flex min-h-[50px] cursor-pointer items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition-all focus-within:ring-2 focus-within:ring-offset-2 motion-reduce:transition-none',
                accent.ring,
                selected
                  ? cn(accent.activeBorder, accent.activeBg, accent.activeText, 'shadow-xs')
                  : 'border-[#E3DFEF] bg-white text-[#1E1B4B] hover:border-[#C4B5FD] hover:bg-[#FAF9FE]',
                disabled && 'cursor-not-allowed opacity-60',
              )}
            >
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={selected}
                disabled={disabled}
                onChange={() => onSelect(opt.value)}
                className="sr-only"
              />
              <span className="text-sm font-semibold">{opt.label}</span>
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border transition-colors',
                  selected
                    ? cn('border-transparent text-white', accent.checkBg)
                    : 'border-[#CBD5E1] bg-white',
                )}
              >
                {selected ? <Check className="h-2.5 w-2.5 stroke-[3]" /> : null}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Step5HouseRules({
  values,
  onChange,
  errors,
  disabled = false,
}: Step5HouseRulesProps) {
  return (
    <div className="space-y-6">
      <PolicyRadioGroup<GenderPolicy>
        name="gender_policy"
        legend="Resident policy"
        icon={Users}
        accent={{
          badge: 'bg-gradient-to-br from-[#5B3FF6] to-[#7C3AED]',
          activeBorder: 'border-[#5B3FF6]',
          activeBg: 'bg-[#F5F3FF]',
          activeText: 'text-[#4338CA]',
          checkBg: 'bg-[#5B3FF6]',
          ring: 'focus-within:ring-[#5B3FF6]',
        }}
        value={values.gender_policy}
        disabled={disabled}
        options={GENDER_POLICY_OPTIONS}
        onSelect={(gender_policy) => onChange({ ...values, gender_policy })}
      />

      <PolicyRadioGroup<FoodPolicy>
        name="food_policy"
        legend="Meals & food"
        icon={UtensilsCrossed}
        accent={{
          badge: 'bg-gradient-to-br from-[#0D9488] to-[#14B8A6]',
          activeBorder: 'border-[#0D9488]',
          activeBg: 'bg-[#F0FDFA]',
          activeText: 'text-[#0F766E]',
          checkBg: 'bg-[#0D9488]',
          ring: 'focus-within:ring-[#0D9488]',
        }}
        value={values.food_policy}
        disabled={disabled}
        options={FOOD_POLICY_OPTIONS}
        onSelect={(food_policy) => onChange({ ...values, food_policy })}
      />

      <PolicyRadioGroup<VisitorPolicy>
        name="visitor_policy"
        legend="Visitor policy"
        icon={DoorOpen}
        accent={{
          badge: 'bg-gradient-to-br from-[#0284C7] to-[#2563EB]',
          activeBorder: 'border-[#0284C7]',
          activeBg: 'bg-[#F0F9FF]',
          activeText: 'text-[#0369A1]',
          checkBg: 'bg-[#0284C7]',
          ring: 'focus-within:ring-[#0284C7]',
        }}
        value={values.visitor_policy}
        disabled={disabled}
        options={VISITOR_POLICY_OPTIONS}
        onSelect={(visitor_policy) => onChange({ ...values, visitor_policy })}
      />

      <PolicyRadioGroup<SmokingPolicy>
        name="smoking_policy"
        legend="Smoking policy"
        icon={CigaretteOff}
        accent={{
          badge: 'bg-gradient-to-br from-[#F59E0B] to-[#D97706]',
          activeBorder: 'border-[#D97706]',
          activeBg: 'bg-[#FFFBEB]',
          activeText: 'text-[#B45309]',
          checkBg: 'bg-[#D97706]',
          ring: 'focus-within:ring-[#D97706]',
        }}
        value={values.smoking_policy}
        disabled={disabled}
        options={SMOKING_POLICY_OPTIONS}
        onSelect={(smoking_policy) => onChange({ ...values, smoking_policy })}
      />

      <div className="rounded-2xl border border-[#ECE9F6] bg-[#FAF9FE] p-4">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#1E1B4B]">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-[#475569] to-[#334155] text-white">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span>Timing</span>
        </div>
        <Input
          id="wizard-curfew-time"
          name="curfew_time"
          label="Gate / curfew time (optional)"
          maxLength={32}
          disabled={disabled}
          value={values.curfew_time}
          {...(errors.curfew_time ? { error: errors.curfew_time } : {})}
          placeholder="e.g., 22:30 or No curfew"
          helper="Enter the time or a short description of the gate policy."
          onChange={(e) => onChange({ ...values, curfew_time: e.target.value })}
        />
      </div>
    </div>
  );
}
