import { z } from 'zod';
import { ApiError } from './api-client';
import { apiClient } from './client';
import { SecureStorageError } from './secure-auth-store';

export type UserRole = 'tenant' | 'owner' | 'admin';
export type PublicSignupRole = 'tenant' | 'owner';

export interface UserResponse {
  id: string;
  email: string;
  role: UserRole;
  status: 'active' | 'suspended' | 'banned' | string;
  email_verified: boolean;
  created_at: string;
}

export interface ProfileResponse {
  full_name: string;
  phone?: string | null;
  avatar_url?: string | null;
  gender?: string | null;
  preferred_budget_min?: number | null;
  preferred_budget_max?: number | null;
  preferred_areas: string[];
  institution_id?: string | null;
}

export interface MeResponse {
  user: UserResponse;
  profile: ProfileResponse | null;
}

export interface AuthResponseNative {
  token: string;
  user: UserResponse;
}

export interface StatusResponse {
  status: string;
}

export interface VerificationResponse {
  status: string;
  message: string;
}

export const emailFieldSchema = z
  .string()
  .trim()
  .min(1, 'Email address is required.')
  .max(255, 'Email address must be at most 255 characters.')
  .refine((v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Please enter a valid email address.');

export const loginSchema = z.object({
  email: emailFieldSchema,
  password: z.string().min(1, 'Password is required.'),
});
export type LoginFormValues = z.infer<typeof loginSchema>;

export const passwordLength = (value: string) => Array.from(value).length;
const newPasswordSchema = z
  .string()
  .refine((v) => passwordLength(v) >= 10, 'Password must be at least 10 characters.')
  .refine((v) => passwordLength(v) <= 128, 'Password must be at most 128 characters.');

export const signupSchema = z
  .object({
    role: z.enum(['tenant', 'owner']),
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters.')
      .max(120, 'Full name must be at most 120 characters.'),
    email: emailFieldSchema,
    phone: z
      .string()
      .trim()
      .max(20, 'Phone number must be at most 20 characters.')
      .optional()
      .or(z.literal('')),
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
    termsAccepted: z.boolean().refine((v) => v === true, {
      message: 'You must agree to the Terms of Use',
    }),
    privacyAccepted: z.boolean().refine((v) => v === true, {
      message: 'You must agree to the Privacy Policy',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });
export type SignupFormValues = z.infer<typeof signupSchema>;

export const forgotPasswordSchema = z.object({
  email: emailFieldSchema,
});
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });
export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;

const NATIVE_HEADERS = { 'X-Client-Type': 'native' } as const;

const userSchema = z.object({
  id: z.uuid(),
  email: emailFieldSchema,
  role: z.enum(['tenant', 'owner', 'admin']),
  status: z.literal('active'),
  email_verified: z.boolean(),
  created_at: z.iso.datetime({ offset: true }),
});
const profileSchema = z.object({
  full_name: z.string(),
  phone: z.string().nullable(),
  avatar_url: z.string().nullable(),
  gender: z.string().nullable(),
  preferred_budget_min: z.number().int().nullable(),
  preferred_budget_max: z.number().int().nullable(),
  preferred_areas: z.array(z.string()),
  institution_id: z.uuid().nullable(),
});
const verificationSchema = z.object({ status: z.literal('ok'), message: z.string().min(1) });
function validate<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success)
    throw new ApiError(
      'INVALID_RESPONSE',
      'The server returned an invalid authentication response.',
    );
  return result.data;
}

function assertNonAdminUser(user: UserResponse): void {
  if (user.role === 'admin') {
    throw new ApiError(
      'ADMIN_NATIVE_ACCESS_DISALLOWED',
      'Administrator access is only available on the Web portal.',
      403,
    );
  }
}

export async function signupApi(payload: {
  role: PublicSignupRole;
  full_name: string;
  email: string;
  phone?: string;
  password: string;
  /** The versions in apps/legal-content.ts that this build shows (T-44M). */
  terms_version: string;
  privacy_version: string;
}): Promise<UserResponse> {
  const user = validate(
    userSchema,
    await apiClient('/auth/signup', {
      method: 'POST',
      headers: NATIVE_HEADERS,
      skipAuth: true,
      body: payload,
    }),
  );
  assertNonAdminUser(user);
  return user;
}

export async function loginApi(
  payload: {
    email: string;
    password: string;
  },
  bearer?: string,
): Promise<AuthResponseNative> {
  const res = validate(
    z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), user: userSchema }),
    await apiClient('/auth/login', {
      ...(bearer ? { bearer } : {}),
      method: 'POST',
      headers: NATIVE_HEADERS,
      body: {
        email: payload.email,
        password: payload.password,
        client_type: 'native',
      },
    }),
  );
  assertNonAdminUser(res.user);
  return res;
}

export async function fetchMeApi(bearer: string): Promise<MeResponse> {
  const res = validate(
    z.object({ user: userSchema, profile: profileSchema.nullable() }),
    await apiClient('/auth/me', {
      ...(bearer ? { bearer } : {}),
      method: 'GET',
      headers: NATIVE_HEADERS,
    }),
  );
  assertNonAdminUser(res.user);
  return res;
}

export async function logoutApi(bearer: string): Promise<StatusResponse> {
  return validate(
    z.object({ status: z.literal('ok') }),
    await apiClient('/auth/logout', {
      ...(bearer ? { bearer } : {}),
      method: 'POST',
      headers: NATIVE_HEADERS,
    }),
  );
}

export async function verifyEmailApi(token: string): Promise<VerificationResponse> {
  return validate(
    verificationSchema,
    await apiClient('/auth/verify-email', {
      method: 'POST',
      headers: NATIVE_HEADERS,
      skipAuth: true,
      body: { token },
    }),
  );
}

export async function resendVerificationApi(email: string): Promise<VerificationResponse> {
  return validate(
    verificationSchema,
    await apiClient('/auth/resend-verification', {
      method: 'POST',
      headers: NATIVE_HEADERS,
      skipAuth: true,
      body: { email },
    }),
  );
}

export async function forgotPasswordApi(email: string): Promise<VerificationResponse> {
  return validate(
    verificationSchema,
    await apiClient('/auth/forgot-password', {
      method: 'POST',
      headers: NATIVE_HEADERS,
      skipAuth: true,
      body: { email },
    }),
  );
}

export async function resetPasswordApi(
  token: string,
  newPassword: string,
): Promise<VerificationResponse> {
  return validate(
    verificationSchema,
    await apiClient('/auth/reset-password', {
      method: 'POST',
      headers: NATIVE_HEADERS,
      skipAuth: true,
      body: { token, new_password: newPassword },
    }),
  );
}

export function formatAuthError(error: unknown): string {
  if (error instanceof SecureStorageError) {
    return error.message;
  }
  if (error instanceof ApiError) {
    if (error.status === 404 && error.code === 'NOT_FOUND') {
      return 'Authentication is currently disabled on this server.';
    }
    if (error.status === 429) {
      return error.retryAfter
        ? `Too many requests. Please wait ${error.retryAfter} seconds and try again.`
        : 'Too many requests. Please wait a moment and try again.';
    }
    if (error.code === 'POLICY_VERSION_OUTDATED') {
      // The policies are part of the build, so only a newer build has the current text.
      return 'Our Terms of Use or Privacy Policy has changed. Update DormioStay from your app store, review the updated policies and try again.';
    }
    if (error.code === 'ADMIN_NATIVE_ACCESS_DISALLOWED') {
      return 'Administrator accounts must sign in on the DormioStay Web portal.';
    }
    if (error.code === 'ACCOUNT_SUSPENDED') {
      return 'Your account is currently suspended. Contact DormioStay support.';
    }
    if (error.code === 'ACCOUNT_BANNED') {
      return 'Your account has been banned and cannot sign in.';
    }
    if (error.code === 'NOT_CONFIGURED') {
      return 'Server connection is not configured for this build.';
    }
    if (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT') {
      return 'Unable to reach DormioStay right now. Check your connection and try again.';
    }
    return error.message || 'Authentication request failed. Please try again.';
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected error occurred. Please try again.';
}

export function roleHomePath(user: UserResponse): string {
  if (!user.email_verified) {
    return '/auth/verify-email';
  }
  if (user.role === 'owner') {
    return '/owner';
  }
  if (user.role === 'tenant') {
    return '/tenant';
  }
  return '/auth/login';
}
