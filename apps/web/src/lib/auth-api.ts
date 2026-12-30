import { z } from 'zod';
import { ApiError, apiClient, clearCsrfToken } from './api-client';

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
  phone?: string | null | undefined;
  avatar_url?: string | null | undefined;
  gender?: string | null | undefined;
  preferred_budget_min?: number | null | undefined;
  preferred_budget_max?: number | null | undefined;
  preferred_areas: string[];
  institution_id?: string | null | undefined;
}

export interface MeResponse {
  user: UserResponse;
  profile: ProfileResponse | null;
}

export interface AuthResponseWeb {
  user: UserResponse;
}

export interface StatusResponse {
  status: string;
}

export interface VerificationResponse {
  status: string;
  message: string;
}

export interface AdminLoginResponse {
  mfa_required: boolean;
  mfa_enrolled: boolean;
  challenge_expires_at: string;
}

export interface AdminMfaSetupResponse {
  otpauth_uri: string;
  secret: string;
  issuer: string;
}

export interface AdminMfaEnableResponse {
  user: UserResponse;
  recovery_codes: string[];
}

export interface AdminRecoveryRegenerateResponse {
  recovery_codes: string[];
}

// =============================================================================
// Zod Schemas (aligned with backend schemas/auth.py and core/security.py)
// =============================================================================

// The FastAPI schema accepts international addresses and trims surrounding whitespace.
const emailAddress = z
  .string()
  .trim()
  .max(255)
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Please enter a valid email address');

export const loginSchema = z.object({
  email: emailAddress,
  password: z.string().min(1, 'Please enter your password'),
});
export type LoginFormValues = z.infer<typeof loginSchema>;

export const signupSchema = z
  .object({
    role: z.enum(['tenant', 'owner']),
    fullName: z.string().trim().min(1, 'Please enter your full name').max(200),
    email: emailAddress,
    phone: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || v.length <= 30, 'Phone number is too long'),
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters')
      .max(255, 'Password is too long'),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    termsAccepted: z.boolean().refine((v) => v === true, {
      message: 'You must agree to the Terms of Use',
    }),
    privacyAccepted: z.boolean().refine((v) => v === true, {
      message: 'You must agree to the Privacy Policy',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
export type SignupFormValues = z.infer<typeof signupSchema>;

export const forgotPasswordSchema = z.object({
  email: emailAddress,
});
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters')
      .max(255, 'Password is too long'),
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;

export const adminLoginSchema = z.object({
  email: emailAddress,
  password: z.string().min(1, 'Please enter your password').max(255),
});
export type AdminLoginFormValues = z.infer<typeof adminLoginSchema>;

/** `XXXX-XXXX-XXXX-XXXX`. The server ignores upper and lower case, spaces and hyphens. */
export const adminRecoveryCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .max(32, 'Recovery code is too long')
    .refine(
      (code) => /^[a-z0-9]{16}$/i.test(code.replace(/[\s-]/g, '')),
      'Enter the whole recovery code: 16 letters and numbers',
    ),
});

export const adminTotpOnlySchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app'),
});
export type AdminTotpOnlyFormValues = z.infer<typeof adminTotpOnlySchema>;

export const adminRecoveryRegenerateSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(255),
});
export type AdminRecoveryRegenerateFormValues = z.infer<typeof adminRecoveryRegenerateSchema>;

// =============================================================================
// Security Helpers (Return URLs, Fragment Token Extraction, Error Formatting)
// =============================================================================

export function getSafeReturnTo(raw: string | null | undefined, fallback = '/'): string {
  if (typeof raw !== 'string') return fallback;
  const path = raw.split(/[?#]/, 1)[0] ?? '';
  if (
    /^\/owner\/properties(?:\/new|\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/edit)?$/i.test(
      path,
    )
  )
    return path;
  // T-27: a public property page (server slug alphabet only), keeping its safe query string.
  if (/^\/property\/[a-z0-9-]{1,80}$/.test(path) && !/[\\\s#]/.test(raw)) return raw;
  // T-28: a guest who tapped Save returns to the search results (same query-string rule), and
  // the Saved page is a destination of its own.
  if (path === '/search' && !/[\\\s#]/.test(raw)) return raw;
  if (path === '/tenant/saved' && raw === path) return raw;
  // T-30: both Visits pages, without a query string.
  if ((path === '/tenant/visits' || path === '/owner/visits') && raw === path) return raw;
  // Only accept concrete application destinations. Encoded separators, dot
  // segments and auth routes have no place in a post-login destination.
  if (
    !/^\/(?:tenant|owner|admin|welcome|showcase|prototype|auth)?\/?$/.test(path) ||
    path.startsWith('//') ||
    /[\\\s#]/.test(raw)
  )
    return fallback;
  return raw;
}

export function roleHomePath(
  role: UserRole | string | undefined,
  adminMfaVerified = false,
): string {
  if (role === 'tenant') return '/tenant/profile';
  if (role === 'owner') return '/owner';
  if (role === 'admin') return adminMfaVerified ? '/admin' : '/admin/mfa';
  return '/';
}

/**
 * Destination for public owner entry points ("For owners", "List Your Property"): Owners go
 * to their properties and guests to sign in. Other signed-in roles get `null`, because the
 * owner routes are Owner-only and v1 keeps one role per account; show
 * `OWNER_ACCOUNT_NOTICE` to tenants instead.
 */
export function ownerEntryPath(role: UserRole | string | null | undefined): string | null {
  if (role === 'owner') return '/owner/properties';
  if (!role) return '/login';
  return null;
}

export const OWNER_ACCOUNT_NOTICE =
  'Listing a property needs a separate owner account. Sign out, then register as a property owner with a different email address.';

export function extractAndScrubFragmentToken(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash;
  if (!hash || hash.length < 2) return null;
  const params = new URLSearchParams(hash.slice(1));
  const token = params.get('token')?.trim() || null;
  if (params.has('token')) {
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`,
    );
  }
  return token;
}

/**
 * Admin sign-in shows what the API answered together with its code, so that for example
 * `AMBIGUOUS_CREDENTIALS` is not mistaken for a wrong password. The API's messages are written for
 * display and do not tell whether an account exists.
 */
export function describeAdminAuthError(error: unknown): { message: string; code: string | null } {
  const general = { message: formatAuthError(error), code: null };
  if (!(error instanceof ApiError)) return general;
  const { code, status } = error;
  // These need the reader's next step more than the server's words.
  const own =
    status === 429 ||
    status >= 500 ||
    code.startsWith('MFA_CHALLENGE') ||
    ['NOT_FOUND', 'NETWORK_ERROR', 'TIMEOUT', 'AUTH_BUSY'].includes(code);
  return { message: own || !error.message ? general.message : error.message, code };
}

export function formatAuthError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return error.retryAfter && /^\d+$/.test(error.retryAfter)
        ? `Too many attempts. Please wait ${error.retryAfter} seconds and try again.`
        : 'Too many attempts. Please wait a moment and try again.';
    }
    if (error.status === 404 && error.code === 'NOT_FOUND') {
      return 'Authentication is currently disabled on this server.';
    }
    if (error.code === 'MFA_CHALLENGE_EXPIRED' || error.code === 'MFA_CHALLENGE_REQUIRED')
      return 'Your challenge has expired. Sign in again.';
    if (error.code === 'POLICY_VERSION_OUTDATED')
      return 'Our Terms of Use or Privacy Policy has changed. Reload this page, review the updated policies and try again.';
    if (error.code === 'WEAK_PASSWORD')
      return 'Choose a longer password and avoid common passwords or repeated characters.';
    if (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT')
      return 'Unable to reach the server. Check your connection and try again.';
    if (error.status === 401) return 'Your credentials or session could not be verified.';
    if (
      error.code === 'TOKEN_EXPIRED' ||
      error.code === 'TOKEN_INVALID' ||
      error.code === 'TOKEN_ALREADY_USED'
    )
      return 'This link has expired or is invalid. Request a new link.';
    if (error.status === 400 || error.status === 422)
      return 'Check your details or request a new link and try again.';
    if (error.code.startsWith('MFA_CHALLENGE'))
      return 'Your challenge is no longer valid. Sign in again.';
    if (error.code === 'AUTH_BUSY') return 'An authentication request is already in progress.';
    return 'The request could not be completed. Please try again.';
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return 'Request was cancelled.';
  }
  return 'An unexpected error occurred. Please try again.';
}

// =============================================================================
// Auth API Operations (Same-origin /api/v1/auth/* via apiClient)
// =============================================================================

const userSchema = z.object({
  id: z.uuid(),
  email: emailAddress,
  role: z.enum(['tenant', 'owner', 'admin']),
  status: z.literal('active'),
  email_verified: z.boolean(),
  created_at: z.iso.datetime({ offset: true }),
});
const publicUser = userSchema.extend({ role: z.enum(['tenant', 'owner']) });
const adminUser = userSchema.extend({ role: z.literal('admin') });
const profile = z.object({
  full_name: z.string(),
  phone: z.string().nullish(),
  avatar_url: z.string().nullish(),
  gender: z.string().nullish(),
  preferred_budget_min: z.number().int().nullish(),
  preferred_budget_max: z.number().int().nullish(),
  preferred_areas: z.array(z.string()),
  institution_id: z.uuid().nullish(),
});
const ok = z.object({ status: z.literal('ok') });
const verification = ok.extend({ message: z.string() });
const recovery = z.array(z.string().min(1)).length(10);

type SessionObserver = (
  phase: 'begin' | 'settled',
  path: string,
  confirmed?: boolean,
) => void | Promise<void>;
const observers = new Set<SessionObserver>();
export function observeSessionWrites(observer: SessionObserver) {
  observers.add(observer);
  return () => {
    observers.delete(observer);
  };
}
let writing = false;
async function performPost<S extends z.ZodType>(path: string, schema: S, body?: unknown) {
  if (writing) throw new ApiError(0, 'AUTH_BUSY', 'Another authentication request is in progress.');
  writing = true;
  const changesSession = [
    '/auth/login',
    '/auth/logout',
    '/auth/reset-password',
    '/auth/verify-email',
    '/auth/admin/login',
    '/auth/admin/mfa/enable',
    '/auth/admin/mfa/verify',
    '/auth/admin/mfa/recovery-codes/regenerate',
  ].includes(path);
  let confirmed = false;
  try {
    if (changesSession) for (const observer of observers) observer('begin', path);
    const answer = await apiClient(path, { method: 'POST', body }).catch((error: unknown) => {
      if (path !== '/auth/logout' || !(error instanceof ApiError) || error.status !== 401)
        throw error;
      clearCsrfToken(); // it may be bound to the ended session
      return { status: 'ok' };
    });
    const result = schema.parse(answer);
    confirmed = true;
    return result;
  } finally {
    try {
      if (changesSession)
        await Promise.all([...observers].map((observer) => observer('settled', path, confirmed)));
    } finally {
      writing = false;
    }
  }
}
function post<S extends z.ZodType>(path: string, schema: S, body?: unknown) {
  // Keep cookie-changing responses ordered across cooperating tabs. Reject a
  // competing intent immediately so it cannot execute under a different user.
  if (navigator.locks) {
    return navigator.locks.request('dormiostay-auth-write', { ifAvailable: true }, (lock) => {
      if (!lock) throw new ApiError(0, 'AUTH_BUSY', 'Authentication request in progress.');
      return performPost(path, schema, body);
    });
  }
  return performPost(path, schema, body);
}
export async function fetchMe(signal?: AbortSignal) {
  return z
    .object({ user: userSchema, profile: profile.nullable() })
    .parse(await apiClient('/auth/me', { cache: 'no-store', ...(signal ? { signal } : {}) }));
}
export async function fetchAdminSession(signal?: AbortSignal) {
  return adminUser.parse(
    await apiClient('/auth/admin/session', { cache: 'no-store', ...(signal ? { signal } : {}) }),
  );
}
export function signupApi(payload: {
  email: string;
  password: string;
  role: PublicSignupRole;
  full_name: string;
  phone?: string;
  terms_version: string;
  privacy_version: string;
}) {
  return post('/auth/signup', publicUser, payload);
}
export function loginApi(payload: { email: string; password: string }) {
  return post('/auth/login', z.object({ user: publicUser }), { ...payload, client_type: 'web' });
}
/** Signs out. A session that had already ended counts as signed out, because nothing is left. */
export function logoutApi() {
  return post('/auth/logout', ok);
}
export function verifyEmailApi(token: string) {
  return post('/auth/verify-email', verification, { token });
}
export function resendVerificationApi(email: string) {
  return post('/auth/resend-verification', verification, { email });
}
export function forgotPasswordApi(email: string) {
  return post('/auth/forgot-password', verification, { email });
}
export function resetPasswordApi(token: string, newPassword: string) {
  return post('/auth/reset-password', verification, { token, new_password: newPassword });
}
export function adminLoginApi(payload: { email: string; password: string }) {
  return post(
    '/auth/admin/login',
    z.object({
      mfa_required: z.literal(true),
      mfa_enrolled: z.boolean(),
      challenge_expires_at: z.iso.datetime({ offset: true }),
    }),
    payload,
  );
}
export function adminMfaSetupApi(currentPassword?: string) {
  return post(
    '/auth/admin/mfa/setup',
    z.object({
      otpauth_uri: z.string().startsWith('otpauth://totp/'),
      secret: z.string().min(1),
      issuer: z.string(),
    }),
    currentPassword ? { current_password: currentPassword } : {},
  );
}
export function adminMfaEnableApi(code: string) {
  return post('/auth/admin/mfa/enable', z.object({ user: adminUser, recovery_codes: recovery }), {
    code,
  });
}
export function adminMfaVerifyApi(code: string) {
  return post('/auth/admin/mfa/verify', z.object({ user: adminUser }), { code });
}
export function adminRecoveryRegenerateApi(currentPassword: string) {
  return post('/auth/admin/mfa/recovery-codes/regenerate', z.object({ recovery_codes: recovery }), {
    current_password: currentPassword,
  });
}
