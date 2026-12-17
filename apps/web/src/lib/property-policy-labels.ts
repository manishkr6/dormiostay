// Single source for house-rule wording, shared by the Owner wizard (T-21) and property details
// (T-27/T-27M). Raw enum values are never shown to users. Defined in the shared
// platform-neutral module; re-exported here so existing Web imports are unchanged.
export {
  FOOD_POLICY_OPTIONS,
  GENDER_POLICY_OPTIONS,
  SMOKING_POLICY_OPTIONS,
  VISITOR_POLICY_OPTIONS,
  foodPolicyLabel,
  genderPolicyLabel,
  smokingPolicyLabel,
  visitorPolicyLabel,
} from '../../../property-detail';
