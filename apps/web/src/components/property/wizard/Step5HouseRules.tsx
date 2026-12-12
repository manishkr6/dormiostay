import { Check } from 'lucide-react';
import { Input } from '../../ui/input';
import type {
  FoodPolicy,
  GenderPolicy,
  SmokingPolicy,
  VisitorPolicy,
} from '../../../lib/properties-api';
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
  options,
  value,
  onSelect,
  disabled,
}: {
  name: string;
  legend: string;
  options: readonly { value: T; label: string; hint?: string }[];
  value: T | null;
  onSelect: (next: T | null) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <legend className="text-sm font-medium text-[#171923]">{legend}</legend>
        {value !== null ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSelect(null)}
            className="text-xs font-medium text-[#64748B] underline hover:text-[#312E81] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
          >
            Clear
          </button>
        ) : null}
      </div>
      <div className="grid gap-2.5 sm:grid-cols-3">
        {options.map((opt) => {
          const selected = value === opt.value;
          return (
            <label
              key={opt.value}
              className={cn(
                'flex min-h-[48px] cursor-pointer items-center justify-between gap-2 rounded-[12px] border px-3.5 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-[#6D4AFF] focus-within:ring-offset-2 motion-reduce:transition-none',
                selected
                  ? 'border-[#6D4AFF] bg-[#F3F0FF] text-[#312E81]'
                  : 'border-[#E5E2DA] bg-white text-[#171923] hover:border-[#CFCABD]',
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
              <span className="text-sm font-medium">{opt.label}</span>
              {selected ? (
                <Check className="h-4 w-4 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
              ) : null}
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
        value={values.gender_policy}
        disabled={disabled}
        options={[
          { value: 'boys', label: 'Boys only' },
          { value: 'girls', label: 'Girls only' },
          { value: 'coed', label: 'Co-ed / Mixed' },
        ]}
        onSelect={(gender_policy) => onChange({ ...values, gender_policy })}
      />

      <PolicyRadioGroup<FoodPolicy>
        name="food_policy"
        legend="Meals & food"
        value={values.food_policy}
        disabled={disabled}
        options={[
          { value: 'included', label: 'Meals included' },
          { value: 'optional', label: 'Optional meal plan' },
          { value: 'not_provided', label: 'Not provided' },
        ]}
        onSelect={(food_policy) => onChange({ ...values, food_policy })}
      />

      <PolicyRadioGroup<VisitorPolicy>
        name="visitor_policy"
        legend="Visitor policy"
        value={values.visitor_policy}
        disabled={disabled}
        options={[
          { value: 'allowed_daytime', label: 'Allowed (daytime)' },
          { value: 'restricted', label: 'Restricted / prior approval' },
          { value: 'not_allowed', label: 'Not allowed' },
        ]}
        onSelect={(visitor_policy) => onChange({ ...values, visitor_policy })}
      />

      <PolicyRadioGroup<SmokingPolicy>
        name="smoking_policy"
        legend="Smoking policy"
        value={values.smoking_policy}
        disabled={disabled}
        options={[
          { value: 'not_allowed', label: 'Not allowed' },
          { value: 'designated_area', label: 'Designated area' },
          { value: 'allowed', label: 'Allowed' },
        ]}
        onSelect={(smoking_policy) => onChange({ ...values, smoking_policy })}
      />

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
  );
}
