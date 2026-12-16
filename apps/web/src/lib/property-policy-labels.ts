// Single source for house-rule wording, shared by the Owner wizard (T-21) and property details
// (T-27). Raw enum values are never shown to users.
import type { FoodPolicy, GenderPolicy, SmokingPolicy, VisitorPolicy } from './properties-api';

export const GENDER_POLICY_OPTIONS: readonly { value: GenderPolicy; label: string }[] = [
  { value: 'boys', label: 'Boys only' },
  { value: 'girls', label: 'Girls only' },
  { value: 'coed', label: 'Co-ed / Mixed' },
];

export const FOOD_POLICY_OPTIONS: readonly { value: FoodPolicy; label: string }[] = [
  { value: 'included', label: 'Meals included' },
  { value: 'optional', label: 'Optional meal plan' },
  { value: 'not_provided', label: 'Not provided' },
];

export const VISITOR_POLICY_OPTIONS: readonly { value: VisitorPolicy; label: string }[] = [
  { value: 'allowed_daytime', label: 'Allowed (daytime)' },
  { value: 'restricted', label: 'Restricted / prior approval' },
  { value: 'not_allowed', label: 'Not allowed' },
];

export const SMOKING_POLICY_OPTIONS: readonly { value: SmokingPolicy; label: string }[] = [
  { value: 'not_allowed', label: 'Not allowed' },
  { value: 'designated_area', label: 'Designated area' },
  { value: 'allowed', label: 'Allowed' },
];

function labelFor<T extends string>(
  options: readonly { value: T; label: string }[],
  value: T | null | undefined,
): string | null {
  return options.find((option) => option.value === value)?.label ?? null;
}

export const genderPolicyLabel = (value: GenderPolicy | null | undefined) =>
  labelFor(GENDER_POLICY_OPTIONS, value);
export const foodPolicyLabel = (value: FoodPolicy | null | undefined) =>
  labelFor(FOOD_POLICY_OPTIONS, value);
export const visitorPolicyLabel = (value: VisitorPolicy | null | undefined) =>
  labelFor(VISITOR_POLICY_OPTIONS, value);
export const smokingPolicyLabel = (value: SmokingPolicy | null | undefined) =>
  labelFor(SMOKING_POLICY_OPTIONS, value);
