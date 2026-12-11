import { z } from 'zod';
import { ApiError } from './api-client';
import { apiClient } from './client';

export type ProfileGender = 'female' | 'male' | 'non_binary' | 'prefer_not_to_say';
export type OwnerApplicationStatus =
  'not_available' | 'draft' | 'submitted' | 'needs_info' | 'approved' | 'rejected';

export interface OwnProfileAccount {
  id: string;
  email: string;
  role: 'tenant' | 'owner';
  status: 'active' | 'suspended' | 'banned';
  email_verified: boolean;
  created_at: string;
  owner_application_status: OwnerApplicationStatus | null;
}

export interface OwnProfileData {
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  gender: ProfileGender | null;
  preferred_budget_min: number | null;
  preferred_budget_max: number | null;
  preferred_areas: string[];
  institution_id: string | null;
}

export interface OwnProfileResponse {
  account: OwnProfileAccount;
  profile: OwnProfileData;
}

export interface UpdateProfilePayload {
  full_name?: string;
  phone?: string | null;
  gender?: ProfileGender | null;
  preferred_budget_min?: number | null;
  preferred_budget_max?: number | null;
  preferred_areas?: string[];
}

export const PHONE_REGEX = /^[0-9+\-\s()]{7,20}$/;

const optionalPhoneField = z
  .string()
  .trim()
  .refine((v) => v === '' || PHONE_REGEX.test(v), {
    message: 'Phone number must be 7-20 valid phone characters.',
  });

const optionalBudgetField = z
  .string()
  .trim()
  .refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) >= 0 && Number(v) <= 1_000_000), {
    message: 'Budget must be a whole number between 0 and 1,000,000.',
  });

export function parsePreferredAreas(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

export const ownerAccountFormSchema = z.object({
  fullName: z
    .string()
    .trim()
    .refine(
      (name) => Array.from(name).length >= 2 && Array.from(name).length <= 120,
      'Full name must be between 2 and 120 characters.',
    ),
  phone: optionalPhoneField,
});
export type OwnerAccountFormValues = z.infer<typeof ownerAccountFormSchema>;

export const tenantProfileFormSchema = ownerAccountFormSchema
  .extend({
    gender: z.enum(['', 'female', 'male', 'non_binary', 'prefer_not_to_say']),
    budgetMin: optionalBudgetField,
    budgetMax: optionalBudgetField,
    preferredAreasText: z.string().refine(
      (raw) => {
        const items = parsePreferredAreas(raw);
        return items.length <= 10 && items.every((area) => Array.from(area).length <= 80);
      },
      { message: 'Enter up to 10 areas, each at most 80 characters.' },
    ),
  })
  .refine(
    (data) => {
      if (!data.budgetMin.trim() || !data.budgetMax.trim()) return true;
      return Number(data.budgetMax.trim()) >= Number(data.budgetMin.trim());
    },
    {
      message: 'Maximum budget must be greater than or equal to minimum budget.',
      path: ['budgetMax'],
    },
  );
export type TenantProfileFormValues = z.infer<typeof tenantProfileFormSchema>;

export async function getMyProfileApi(
  bearer: string,
  signal?: AbortSignal,
): Promise<OwnProfileResponse> {
  return apiClient<OwnProfileResponse>('/users/me/profile', {
    bearer,
    ...(signal ? { signal } : {}),
  });
}

export async function updateMyProfileApi(
  payload: UpdateProfilePayload,
  bearer: string,
  signal: AbortSignal,
): Promise<OwnProfileResponse> {
  return apiClient<OwnProfileResponse>('/users/me/profile', {
    method: 'PATCH',
    bearer,
    signal,
    body: payload,
  });
}

export function formatProfileError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Please sign in again.';
    }
    if (error.status === 403) {
      return error.message || 'This account does not have permission to access this profile.';
    }
    const fieldMsgs = Object.values(error.fields);
    if (fieldMsgs.length > 0 && fieldMsgs[0]) {
      return fieldMsgs[0];
    }
    return error.message;
  }
  return 'Network error while reaching DormioStay. Check your connection and try again.';
}

export function profileAccessDenied(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 401 ||
      (error.status === 403 && ['ACCOUNT_DISABLED', 'FORBIDDEN_ROLE'].includes(error.code)))
  );
}
