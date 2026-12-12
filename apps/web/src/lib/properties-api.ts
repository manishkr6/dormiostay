import { z } from 'zod';
import { apiClient } from './api-client';
import type { PropertyImageRecord } from './property-images-api';

export type PropertyStatus =
  | 'draft'
  | 'pending_review'
  | 'changes_requested'
  | 'approved'
  | 'rejected'
  | 'suspended'
  | 'archived';

export type PropertyVerificationStatus = 'unverified' | 'verified';
export type SharingType = 'single' | 'double' | 'triple' | 'four';
export type GenderPolicy = 'boys' | 'girls' | 'coed';
export type FoodPolicy = 'included' | 'optional' | 'not_provided';
export type VisitorPolicy = 'allowed_daytime' | 'restricted' | 'not_allowed';
export type SmokingPolicy = 'allowed' | 'designated_area' | 'not_allowed';

export interface OwnerPropertyLocation {
  id: string;
  property_id: string;
  location_id: string;
  private_full_address: string;
  public_address_text: string;
  latitude: number;
  longitude: number;
  public_latitude: number;
  public_longitude: number;
  show_exact_location: boolean;
  landmark: string | null;
  created_at: string;
  updated_at: string;
}

export interface RoomConfiguration {
  id: string;
  property_id: string;
  sharing_type: SharingType;
  description: string | null;
  monthly_rent: number;
  security_deposit: number;
  additional_charges: string | null;
  total_beds: number;
  available_beds: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface OwnerPropertyDetail {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  category_id: string;
  description: string | null;
  gender_policy: GenderPolicy | null;
  food_policy: FoodPolicy | null;
  visitor_policy: VisitorPolicy | null;
  curfew_time: string | null;
  smoking_policy: SmokingPolicy | null;
  status: PropertyStatus;
  verification_status: PropertyVerificationStatus;
  review_version?: number;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  rejection_reason?: string | null;
  suspension_reason?: string | null;
  published_at: string | null;
  last_availability_update_at: string | null;
  view_count: number;
  created_at: string;
  updated_at: string;
  location: OwnerPropertyLocation | null;
  rooms: RoomConfiguration[];
  images: PropertyImageRecord[];
  amenity_ids: string[];
}

export interface PropertyCreatePayload {
  name: string;
  category_id: string;
  description?: string | null;
}

export interface PropertyBasicStepPayload {
  name?: string;
  category_id?: string;
  description?: string | null;
}

export interface PropertyLocationPayload {
  location_id: string;
  private_full_address: string;
  public_address_text: string;
  latitude: number;
  longitude: number;
  public_latitude?: number | null;
  public_longitude?: number | null;
  show_exact_location: boolean;
  landmark?: string | null;
}

export interface PropertyHouseRulesPayload {
  gender_policy?: GenderPolicy | null;
  food_policy?: FoodPolicy | null;
  visitor_policy?: VisitorPolicy | null;
  curfew_time?: string | null;
  smoking_policy?: SmokingPolicy | null;
}

export interface RoomConfigurationCreatePayload {
  sharing_type: SharingType;
  description?: string | null;
  monthly_rent: number;
  security_deposit: number;
  additional_charges?: string | null;
  total_beds: number;
  available_beds: number;
}

export interface RoomConfigurationUpdatePayload {
  sharing_type?: SharingType;
  description?: string | null;
  monthly_rent?: number;
  security_deposit?: number;
  additional_charges?: string | null;
  total_beds?: number;
  available_beds?: number;
  is_active?: boolean;
}

export const basicStepSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, 'Property name must be at least 3 characters.')
    .max(160, 'Property name must be 160 characters or fewer.'),
  category_id: z.string().min(1, 'Please select a property category.'),
  description: z
    .string()
    .trim()
    .max(4000, 'Description must be 4,000 characters or fewer.')
    .optional(),
});

export const locationStepSchema = z
  .object({
    location_id: z.string().min(1, 'Please select a supported location.'),
    private_full_address: z
      .string()
      .trim()
      .min(5, 'Private full address must be at least 5 characters.')
      .max(500, 'Private full address must be 500 characters or fewer.'),
    public_address_text: z
      .string()
      .trim()
      .min(3, 'Public address must be at least 3 characters.')
      .max(300, 'Public address must be 300 characters or fewer.'),
    landmark: z.string().trim().max(200, 'Landmark must be 200 characters or fewer.').optional(),
    latitude: z
      .number({ error: 'Latitude must be a valid number.' })
      .min(-90, 'Latitude must be between -90 and 90.')
      .max(90, 'Latitude must be between -90 and 90.'),
    longitude: z
      .number({ error: 'Longitude must be a valid number.' })
      .min(-180, 'Longitude must be between -180 and 180.')
      .max(180, 'Longitude must be between -180 and 180.'),
    show_exact_location: z.boolean(),
  })
  .refine(
    (data) => {
      const priv = data.private_full_address.toLowerCase().replace(/\s+/g, ' ').trim();
      const pub = data.public_address_text.toLowerCase().replace(/\s+/g, ' ').trim();
      const lm = (data.landmark ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
      return !pub.includes(priv) && (!lm || !lm.includes(priv));
    },
    {
      message: 'Public address and landmark must not contain the full private address.',
      path: ['public_address_text'],
    },
  );

export const roomFormSchema = z
  .object({
    sharing_type: z.enum(['single', 'double', 'triple', 'four']),
    description: z
      .string()
      .trim()
      .max(1000, 'Room description must be 1,000 characters or fewer.')
      .optional(),
    monthly_rent: z
      .number({ error: 'Monthly rent is required.' })
      .int('Monthly rent must be a whole rupee amount.')
      .min(1, 'Monthly rent must be greater than ₹0.')
      .max(1_000_000, 'Monthly rent cannot exceed ₹10,00,000.'),
    security_deposit: z
      .number({ error: 'Security deposit must be a whole rupee amount.' })
      .int('Security deposit must be a whole rupee amount.')
      .min(0, 'Security deposit cannot be negative.')
      .max(5_000_000, 'Security deposit cannot exceed ₹50,00,000.'),
    additional_charges: z
      .string()
      .trim()
      .max(500, 'Additional charges must be 500 characters or fewer.')
      .optional(),
    total_beds: z
      .number({ error: 'Total beds is required.' })
      .int('Total beds must be a whole number.')
      .min(1, 'Total beds must be at least 1.')
      .max(500, 'Total beds cannot exceed 500.'),
    available_beds: z
      .number({ error: 'Available beds is required.' })
      .int('Available beds must be a whole number.')
      .min(0, 'Available beds cannot be negative.')
      .max(500, 'Available beds cannot exceed 500.'),
  })
  .refine((data) => data.available_beds <= data.total_beds, {
    message: 'Available beds cannot exceed total beds.',
    path: ['available_beds'],
  });

export const houseRulesSchema = z.object({
  gender_policy: z.enum(['boys', 'girls', 'coed']).nullable(),
  food_policy: z.enum(['included', 'optional', 'not_provided']).nullable(),
  visitor_policy: z.enum(['allowed_daytime', 'restricted', 'not_allowed']).nullable(),
  smoking_policy: z.enum(['allowed', 'designated_area', 'not_allowed']).nullable(),
  curfew_time: z.string().trim().max(32, 'Curfew time must be 32 characters or fewer.').optional(),
});

export function ownerPropertiesQueryKey(ownerId: string) {
  return ['owner', ownerId, 'properties'] as const;
}

export function ownerPropertyDetailQueryKey(ownerId: string, propertyId: string) {
  return ['owner', ownerId, 'properties', propertyId] as const;
}

export async function listOwnerProperties(signal?: AbortSignal): Promise<OwnerPropertyDetail[]> {
  return apiClient<OwnerPropertyDetail[]>('/owner/properties', signal ? { signal } : {});
}

export async function getOwnerProperty(
  propertyId: string,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(
    `/owner/properties/${propertyId}`,
    signal ? { signal } : {},
  );
}

export async function createOwnerPropertyDraft(
  payload: PropertyCreatePayload,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>('/owner/properties', {
    method: 'POST',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function updateOwnerPropertyBasicStep(
  propertyId: string,
  basic: PropertyBasicStepPayload,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}`, {
    method: 'PATCH',
    body: { step: 'basic', basic },
    ...(signal ? { signal } : {}),
  });
}

export async function setOwnerPropertyLocation(
  propertyId: string,
  payload: PropertyLocationPayload,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}/location`, {
    method: 'PUT',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function setOwnerPropertyAmenities(
  propertyId: string,
  amenityIds: string[],
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}/amenities`, {
    method: 'PUT',
    body: { amenity_ids: amenityIds },
    ...(signal ? { signal } : {}),
  });
}

export async function setOwnerPropertyHouseRules(
  propertyId: string,
  payload: PropertyHouseRulesPayload,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}/rules`, {
    method: 'PUT',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function submitOwnerProperty(
  propertyId: string,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}/submit`, {
    method: 'POST',
    ...(signal ? { signal } : {}),
  });
}

export async function addOwnerPropertyRoom(
  propertyId: string,
  payload: RoomConfigurationCreatePayload,
  signal?: AbortSignal,
): Promise<RoomConfiguration> {
  return apiClient<RoomConfiguration>(`/owner/properties/${propertyId}/rooms`, {
    method: 'POST',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function updateOwnerPropertyRoom(
  propertyId: string,
  roomId: string,
  payload: RoomConfigurationUpdatePayload,
  signal?: AbortSignal,
): Promise<RoomConfiguration> {
  return apiClient<RoomConfiguration>(`/owner/properties/${propertyId}/rooms/${roomId}`, {
    method: 'PATCH',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function removeOwnerPropertyRoom(
  propertyId: string,
  roomId: string,
  signal?: AbortSignal,
): Promise<RoomConfiguration> {
  return apiClient<RoomConfiguration>(`/owner/properties/${propertyId}/rooms/${roomId}`, {
    method: 'DELETE',
    ...(signal ? { signal } : {}),
  });
}

export const WIZARD_STEPS = [
  { step: 1, key: 'basic', label: 'Basic info', title: "Let's introduce your property." },
  { step: 2, key: 'location', label: 'Address & map', title: 'Where is your property located?' },
  { step: 3, key: 'rooms', label: 'Rooms & pricing', title: 'Tell us about your rooms.' },
  {
    step: 4,
    key: 'amenities',
    label: 'Amenities',
    title: 'What makes your property comfortable?',
  },
  { step: 5, key: 'rules', label: 'House rules', title: 'Set your house rules.' },
  { step: 6, key: 'photos', label: 'Photos', title: 'Show what makes your stay special.' },
  { step: 7, key: 'review', label: 'Review & submit', title: 'Your property is almost ready.' },
] as const;

export type WizardStepNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export function formatRupees(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function sharingLabel(sharing: SharingType): string {
  switch (sharing) {
    case 'single':
      return 'Single';
    case 'double':
      return 'Double';
    case 'triple':
      return 'Triple';
    case 'four':
      return 'Four-sharing';
  }
}

export function isPropertyEditable(status: PropertyStatus): boolean {
  return status === 'draft' || status === 'changes_requested';
}

export function resolveDeterministicResumeStep(property: OwnerPropertyDetail): WizardStepNumber {
  if (!property.location) return 2;
  const activeRooms = property.rooms.filter((r) => r.is_active);
  if (activeRooms.length === 0) return 3;
  const hasRules =
    property.gender_policy !== null ||
    property.food_policy !== null ||
    property.visitor_policy !== null ||
    property.smoking_policy !== null ||
    Boolean(property.curfew_time);
  if (property.amenity_ids.length === 0 && !hasRules && property.images.length === 0) {
    return 4;
  }
  if (!hasRules && property.images.length === 0) {
    return 5;
  }
  if (property.images.filter((img) => img.is_active).length === 0) {
    return 6;
  }
  return 7;
}

const STEP_HINT_PREFIX = 'dormiostay:t21:step:';

export function readWizardStepHint(ownerId: string, propertyId: string): WizardStepNumber | null {
  try {
    const raw = window.sessionStorage.getItem(`${STEP_HINT_PREFIX}${ownerId}:${propertyId}`);
    if (!raw) return null;
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 7) {
      return n as WizardStepNumber;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeWizardStepHint(
  ownerId: string,
  propertyId: string,
  step: WizardStepNumber,
): void {
  try {
    window.sessionStorage.setItem(`${STEP_HINT_PREFIX}${ownerId}:${propertyId}`, String(step));
  } catch {
    // Ignore storage unavailability in restricted contexts.
  }
}

export function clearWizardStepHintsForOwner(ownerId?: string): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (!k) continue;
      if (
        ownerId ? k.startsWith(`${STEP_HINT_PREFIX}${ownerId}:`) : k.startsWith(STEP_HINT_PREFIX)
      ) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.sessionStorage.removeItem(k);
    }
  } catch {
    // Ignore storage unavailability.
  }
}
