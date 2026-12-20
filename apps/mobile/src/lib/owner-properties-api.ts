import { z } from 'zod';
import { apiClient } from './client';
import {
  apiId,
  apiTimestamp,
  bedCounts,
  canonicalId,
  checkResponse,
  haveUniqueIds,
  isSameId,
  withinCapacity,
} from './response-validation';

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

export interface PropertyImageRecord {
  id: string;
  property_id: string;
  cloudinary_public_id: string;
  url: string;
  alt_text: string;
  sort_order: number;
  is_cover: boolean;
  is_active: boolean;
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
  review_version: number;
  submitted_at: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  rejection_reason: string | null;
  suspension_reason: string | null;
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
  description?: string | null | undefined;
}

export interface PropertyBasicStepPayload {
  name?: string | undefined;
  category_id?: string | undefined;
  description?: string | null | undefined;
}

export interface PropertyLocationPayload {
  location_id: string;
  private_full_address: string;
  public_address_text: string;
  latitude: number;
  longitude: number;
  public_latitude?: number | null | undefined;
  public_longitude?: number | null | undefined;
  show_exact_location: boolean;
  landmark?: string | null | undefined;
}

export interface RoomConfigurationCreatePayload {
  sharing_type: SharingType;
  description?: string | null | undefined;
  monthly_rent: number;
  security_deposit: number;
  additional_charges?: string | null | undefined;
  total_beds: number;
  available_beds: number;
}

export interface RoomConfigurationUpdatePayload {
  sharing_type?: SharingType | undefined;
  description?: string | null | undefined;
  monthly_rent?: number | undefined;
  security_deposit?: number | undefined;
  additional_charges?: string | null | undefined;
  total_beds?: number | undefined;
  available_beds?: number | undefined;
  is_active?: boolean | undefined;
}

export interface PropertyHouseRulesPayload {
  gender_policy?: GenderPolicy | null | undefined;
  food_policy?: FoodPolicy | null | undefined;
  visitor_policy?: VisitorPolicy | null | undefined;
  curfew_time?: string | null | undefined;
  smoking_policy?: SmokingPolicy | null | undefined;
}

export const WIZARD_STEPS = [
  { key: 'basic', label: 'Basic Info' },
  { key: 'location', label: 'Address & Map' },
  { key: 'rooms', label: 'Rooms & Pricing' },
  { key: 'amenities', label: 'Amenities' },
  { key: 'rules', label: 'House Rules' },
  { key: 'photos', label: 'Photos' },
  { key: 'review', label: 'Review & Submit' },
] as const;

export const OWNER_PROPERTY_EDITABLE_STATUSES: readonly PropertyStatus[] = [
  'draft',
  'changes_requested',
];

export function isPropertyEditable(status: PropertyStatus): boolean {
  return OWNER_PROPERTY_EDITABLE_STATUSES.includes(status);
}

export const OWNER_EDITABLE_LISTING_NOTE =
  'Only draft and changes-requested listings can be edited here.';

export function resolveDeterministicResumeStep(property: OwnerPropertyDetail): number {
  if (!property.location) return 1;
  const activeRooms = property.rooms.filter((r) => r.is_active);
  if (activeRooms.length === 0) return 2;
  const hasRules =
    property.gender_policy !== null ||
    property.food_policy !== null ||
    property.visitor_policy !== null ||
    property.smoking_policy !== null ||
    Boolean(property.curfew_time);
  const activeImages = property.images.filter((img) => img.is_active);
  if (property.amenity_ids.length === 0 && !hasRules && activeImages.length === 0) {
    return 3;
  }
  if (!hasRules && activeImages.length === 0) {
    return 4;
  }
  if (activeImages.length === 0) {
    return 5;
  }
  return 6;
}

export const basicStepSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, 'Property name must be at least 3 characters.')
    .max(160, 'Property name must be 160 characters or fewer.'),
  category_id: z.string().uuid('Please select a property category.'),
  description: z
    .string()
    .trim()
    .max(4000, 'Description must be 4,000 characters or fewer.')
    .optional()
    .nullable(),
});

export const locationStepSchema = z
  .object({
    location_id: z.string().uuid('Please select a supported location.'),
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
    landmark: z
      .string()
      .trim()
      .max(200, 'Landmark must be 200 characters or fewer.')
      .optional()
      .nullable(),
    latitude: z
      .number()
      .finite('Place the pin on the map.')
      .min(-90, 'Latitude must be between -90 and 90.')
      .max(90, 'Latitude must be between -90 and 90.'),
    longitude: z
      .number()
      .finite('Place the pin on the map.')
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
      message: 'Public address and landmark must not contain the private full address.',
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
      .optional()
      .nullable(),
    monthly_rent: z.coerce
      .number()
      .int('Monthly rent must be a whole rupee amount.')
      .min(1, 'Monthly rent must be greater than ₹0.')
      .max(1_000_000, 'Monthly rent cannot exceed ₹10,00,000.'),
    security_deposit: z.coerce
      .number()
      .int('Security deposit must be a whole rupee amount.')
      .min(0, 'Security deposit cannot be negative.')
      .max(5_000_000, 'Security deposit cannot exceed ₹50,00,000.'),
    additional_charges: z
      .string()
      .trim()
      .max(500, 'Additional charges note must be 500 characters or fewer.')
      .optional()
      .nullable(),
    total_beds: z.coerce
      .number()
      .int('Total beds must be a whole number.')
      .min(1, 'Total beds must be at least 1.')
      .max(500, 'Total beds cannot exceed 500.'),
    available_beds: z.coerce
      .number()
      .int('Available beds must be a whole number.')
      .min(0, 'Available beds cannot be negative.')
      .max(500, 'Available beds cannot exceed 500.'),
  })
  .refine((v) => v.available_beds <= v.total_beds, {
    path: ['available_beds'],
    message: 'Available beds cannot exceed total beds.',
  });

export const houseRulesSchema = z.object({
  gender_policy: z.enum(['boys', 'girls', 'coed']),
  food_policy: z.enum(['included', 'optional', 'not_provided']),
  visitor_policy: z.enum(['allowed_daytime', 'restricted', 'not_allowed']),
  curfew_time: z
    .string()
    .trim()
    .max(32, 'Curfew time must be 32 characters or fewer.')
    .optional()
    .nullable(),
  smoking_policy: z.enum(['allowed', 'designated_area', 'not_allowed']),
});

export const ownerPropertyQueryKeys = {
  all: (ownerId: string, sessionGeneration: number) =>
    ['owner-properties', ownerId, sessionGeneration] as const,
  list: (ownerId: string, sessionGeneration: number) =>
    ['owner-properties', ownerId, sessionGeneration, 'list'] as const,
  detail: (ownerId: string, sessionGeneration: number, propertyId: string) =>
    ['owner-properties', ownerId, sessionGeneration, 'detail', canonicalId(propertyId)] as const,
};

export function formatRupees(rupees: number | null): string {
  if (rupees === null) return '—';
  return `₹${Math.round(rupees).toLocaleString('en-IN')}`;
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

export function statusLabel(status: PropertyStatus): string {
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'pending_review':
      return 'Pending review';
    case 'changes_requested':
      return 'Changes requested';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'suspended':
      return 'Suspended';
    case 'archived':
      return 'Archived';
  }
}

export function statusTone(status: PropertyStatus): 'success' | 'warning' | 'error' | 'info' {
  switch (status) {
    case 'approved':
      return 'success';
    case 'changes_requested':
    case 'pending_review':
      return 'warning';
    case 'rejected':
    case 'suspended':
      return 'error';
    case 'draft':
    case 'archived':
      return 'info';
  }
}

/** Statuses whose bed counts can change through the T-23 availability endpoint. */
export function isAvailabilityEditable(status: PropertyStatus): boolean {
  return status === 'approved' || isPropertyEditable(status);
}

export const propertyStatusSchema = z.enum([
  'draft',
  'pending_review',
  'changes_requested',
  'approved',
  'rejected',
  'suspended',
  'archived',
]);

const identity = z.string().min(1);

export const roomSchema = z
  .object({
    id: apiId,
    property_id: apiId,
    sharing_type: z.enum(['single', 'double', 'triple', 'four']),
    description: z.string().nullable(),
    monthly_rent: z.number(),
    security_deposit: z.number(),
    additional_charges: z.string().nullable(),
    ...bedCounts,
    is_active: z.boolean(),
    created_at: apiTimestamp,
    updated_at: apiTimestamp,
  })
  .refine(withinCapacity);

export const propertyImageSchema = z.object({
  id: apiId,
  property_id: apiId,
  cloudinary_public_id: identity,
  url: z.string(),
  is_cover: z.boolean(),
  is_active: z.boolean(),
});

/**
 * Where the server stores a photo of a listing. An upload may be named by this full path or by its
 * leaf alone. Anything else, including another listing's path or a listing id that is not a UUID,
 * gives null.
 */
export function listingPhotoPath(propertyId: string, publicId: string): string | null {
  if (!apiId.safeParse(propertyId).success) return null;
  const folder = `dormiostay/properties/${canonicalId(propertyId)}/`;
  const leaf = publicId.startsWith(folder) ? publicId.slice(folder.length) : publicId;
  return /^[0-9a-f]{32}$/.test(leaf) ? folder + leaf : null;
}

/** A listing of `ownerId` whose rooms, photos and location are all its own. The location may be null. */
const ownPropertySchema = (ownerId: string) =>
  z
    .object({
      id: apiId,
      owner_id: z.string().refine((id) => isSameId(id, ownerId)),
      name: z.string(),
      status: propertyStatusSchema,
      review_notes: z.string().nullable(),
      rejection_reason: z.string().nullable(),
      suspension_reason: z.string().nullable(),
      last_availability_update_at: apiTimestamp.nullable(),
      created_at: apiTimestamp,
      updated_at: apiTimestamp,
      location: z.object({ property_id: identity, public_address_text: z.string() }).nullable(),
      rooms: z.array(roomSchema),
      images: z.array(propertyImageSchema),
      amenity_ids: z.array(identity),
    })
    .refine(
      ({ id, rooms, images, location }) =>
        rooms.every((room) => isSameId(room.property_id, id)) &&
        haveUniqueIds(rooms) &&
        images.every(
          (image) =>
            isSameId(image.property_id, id) &&
            image.cloudinary_public_id === listingPhotoPath(id, image.cloudinary_public_id),
        ) &&
        (location === null || isSameId(location.property_id, id)),
    );

/** Returns `data` itself if it is the requested listing of this Owner; otherwise it is unusable. */
export function checkOwnProperty(
  data: OwnerPropertyDetail,
  ownerId: string,
  propertyId: string,
): OwnerPropertyDetail {
  return checkResponse(
    ownPropertySchema(ownerId).refine((property) => isSameId(property.id, propertyId)),
    data,
  );
}

/** The listings of `ownerId`. An answer that holds any other listing is rejected as a whole. */
export async function listOwnerProperties(
  bearer: string,
  ownerId: string,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail[]> {
  const data = await apiClient<OwnerPropertyDetail[]>('/owner/properties', {
    bearer,
    ...(signal ? { signal } : {}),
  });
  return checkResponse(z.array(ownPropertySchema(ownerId)), data);
}

/** Creates a draft. Never retried: an unusable success leaves the creation unconfirmed. */
export async function createOwnerProperty(
  bearer: string,
  ownerId: string,
  payload: PropertyCreatePayload,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  const data = await apiClient<OwnerPropertyDetail>('/owner/properties', {
    method: 'POST',
    bearer,
    body: payload,
    ...(signal ? { signal } : {}),
  });
  return checkResponse(ownPropertySchema(ownerId), data);
}

export async function getOwnerProperty(
  bearer: string,
  ownerId: string,
  propertyId: string,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  const data = await apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}`, {
    bearer,
    ...(signal ? { signal } : {}),
  });
  return checkOwnProperty(data, ownerId, propertyId);
}

export async function updateOwnerPropertyBasic(
  bearer: string,
  propertyId: string,
  basic: PropertyBasicStepPayload,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}`, {
    method: 'PATCH',
    bearer,
    body: { step: 'basic', basic },
    ...(signal ? { signal } : {}),
  });
}

export async function updateOwnerPropertyLocation(
  bearer: string,
  propertyId: string,
  payload: PropertyLocationPayload,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}/location`, {
    method: 'PUT',
    bearer,
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function updateOwnerPropertyAmenities(
  bearer: string,
  propertyId: string,
  amenityIds: string[],
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}/amenities`, {
    method: 'PUT',
    bearer,
    body: { amenity_ids: amenityIds },
    ...(signal ? { signal } : {}),
  });
}

export async function updateOwnerPropertyRules(
  bearer: string,
  propertyId: string,
  payload: PropertyHouseRulesPayload,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}/rules`, {
    method: 'PUT',
    bearer,
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

/**
 * Returns the answer to a room change only if it is a room of `propertyId` that shows what was
 * requested. Anything else, including an empty success, leaves the change unconfirmed.
 */
function checkRoomAnswer(
  data: RoomConfiguration,
  propertyId: string,
  matches: (room: RoomConfiguration) => boolean,
): RoomConfiguration {
  return checkResponse(
    roomSchema.refine(
      (room) => isSameId(room.property_id, propertyId) && matches(room as RoomConfiguration),
    ),
    data,
  );
}

/** Whether the room holds every submitted value. The server stores blank text as null. */
function holdsSubmitted(room: RoomConfiguration, payload: RoomConfigurationUpdatePayload): boolean {
  const stored = (value: unknown) => (typeof value === 'string' ? value.trim() || null : value);
  return (Object.keys(payload) as (keyof RoomConfigurationUpdatePayload)[]).every(
    (field) => payload[field] === undefined || stored(payload[field]) === room[field],
  );
}

/** `existing` are the rooms the listing already had: a new room cannot be one of them. */
export async function createOwnerRoom(
  bearer: string,
  propertyId: string,
  payload: RoomConfigurationCreatePayload,
  existing: readonly { id: string }[],
  signal?: AbortSignal,
): Promise<RoomConfiguration> {
  const data = await apiClient<RoomConfiguration>(`/owner/properties/${propertyId}/rooms`, {
    method: 'POST',
    bearer,
    body: payload,
    ...(signal ? { signal } : {}),
  });
  return checkRoomAnswer(
    data,
    propertyId,
    (room) =>
      room.is_active &&
      !existing.some(({ id }) => isSameId(id, room.id)) &&
      holdsSubmitted(room, payload),
  );
}

export async function updateOwnerRoom(
  bearer: string,
  propertyId: string,
  roomId: string,
  payload: RoomConfigurationUpdatePayload,
  signal?: AbortSignal,
): Promise<RoomConfiguration> {
  const data = await apiClient<RoomConfiguration>(
    `/owner/properties/${propertyId}/rooms/${roomId}`,
    { method: 'PATCH', bearer, body: payload, ...(signal ? { signal } : {}) },
  );
  return checkRoomAnswer(
    data,
    propertyId,
    (room) => isSameId(room.id, roomId) && holdsSubmitted(room, payload),
  );
}

export async function deactivateOwnerRoom(
  bearer: string,
  propertyId: string,
  roomId: string,
  signal?: AbortSignal,
): Promise<RoomConfiguration> {
  const data = await apiClient<RoomConfiguration>(
    `/owner/properties/${propertyId}/rooms/${roomId}`,
    { method: 'DELETE', bearer, ...(signal ? { signal } : {}) },
  );
  // The server also empties a room that it deactivates.
  return checkRoomAnswer(
    data,
    propertyId,
    (room) => isSameId(room.id, roomId) && !room.is_active && room.available_beds === 0,
  );
}

export async function submitOwnerProperty(
  bearer: string,
  propertyId: string,
  signal?: AbortSignal,
): Promise<OwnerPropertyDetail> {
  return apiClient<OwnerPropertyDetail>(`/owner/properties/${propertyId}/submit`, {
    method: 'POST',
    bearer,
    ...(signal ? { signal } : {}),
  });
}
