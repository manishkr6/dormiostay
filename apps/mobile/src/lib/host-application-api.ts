import { fetch as expoFetch } from 'expo/fetch';
import { useQuery } from '@tanstack/react-query';
import { ApiError } from './api-client';
import { apiClient } from './client';
import { configuredApiBase, isDevelopment } from './config';
import type { OwnerApplicationStatus } from './profile-api';

export type HostApplicationStatus = Exclude<OwnerApplicationStatus, 'not_available'>;
export type DocumentType = 'government_id' | 'property_proof' | 'business_license' | 'other';
export type AllowedDocumentContentType = 'application/pdf' | 'image/jpeg' | 'image/png';

export const MAX_VERIFICATION_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const ALLOWED_DOCUMENT_CONTENT_TYPES: readonly AllowedDocumentContentType[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
];

const AADHAAR_TWELVE_DIGIT_RE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;

export interface VerificationDocument {
  id: string;
  doc_type: DocumentType;
  content_type: AllowedDocumentContentType;
  size_bytes: number;
  status: 'uploaded' | 'verified' | 'rejected';
  created_at: string;
}

export interface HostApplication {
  id: string;
  status: HostApplicationStatus;
  legal_name: string;
  business_name: string | null;
  contact_phone: string;
  property_address: string;
  city_location_id: string | null;
  notes: string | null;
  review_notes: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  documents: VerificationDocument[];
}

export interface HostApplicationUpsertPayload {
  action: 'draft' | 'submit';
  legal_name: string;
  business_name: string | null;
  contact_phone: string;
  property_address: string;
  city_location_id: string | null;
  notes: string | null;
}

export interface DocumentPresignResponse {
  upload_url: string;
  storage_key: string;
  expires_in: number;
  upload_token: string;
  content_type: AllowedDocumentContentType;
}

export function containsFullAadhaarNumber(value: string): boolean {
  return AADHAAR_TWELVE_DIGIT_RE.test(value);
}

const R2_HOST_RE = /^[a-z0-9]+\.r2\.cloudflarestorage\.com$/;
const B2_HOST_RE = /^s3\.[a-z]+-[a-z]+-[0-9]{3}\.backblazeb2\.com$/;

/** Cloudflare R2 links sign `If-None-Match`; Backblaze B2 rejects it, so its links do not. */
function signsIfNoneMatch(url: URL): boolean {
  let signed = '';
  url.searchParams.forEach((value, name) => {
    if (name.toLowerCase() === 'x-amz-signedheaders') signed ||= value;
  });
  return signed.toLowerCase().split(';').includes('if-none-match');
}

export function validateStorageUploadUrl(uploadUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(uploadUrl);
  } catch {
    throw new ApiError('INVALID_STORAGE_URL', 'Invalid storage upload URL.');
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new ApiError('INVALID_STORAGE_URL', 'Storage upload URL must use HTTPS.');
  }

  const origin = process.env.EXPO_PUBLIC_R2_UPLOAD_ORIGIN;
  const matchesBucket =
    parsed.origin === origin &&
    (R2_HOST_RE.test(parsed.hostname) || B2_HOST_RE.test(parsed.hostname)) &&
    !parsed.port;
  const local =
    isDevelopment() &&
    ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) &&
    configuredApiBase() &&
    parsed.origin === new URL(configuredApiBase()!).origin &&
    parsed.pathname.startsWith('/__local_r2/');
  if (parsed.hash || (!matchesBucket && !local)) {
    throw new ApiError('INVALID_STORAGE_URL', 'Unexpected storage upload destination.');
  }
  return parsed;
}

export async function getOwnHostApplication(
  bearer: string,
  signal?: AbortSignal,
): Promise<HostApplication | null> {
  const res = await apiClient<{ application: HostApplication | null }>('/owner/application', {
    bearer,
    ...(signal ? { signal } : {}),
  });
  return res.application;
}

export async function upsertOwnHostApplication(
  payload: HostApplicationUpsertPayload,
  bearer: string,
  signal?: AbortSignal,
): Promise<HostApplication> {
  return apiClient<HostApplication>('/owner/application', {
    method: 'POST',
    body: payload,
    bearer,
    ...(signal ? { signal } : {}),
  });
}

export async function presignOwnerDocument(
  payload: {
    doc_type: DocumentType;
    content_type: AllowedDocumentContentType;
    size: number;
  },
  bearer: string,
  signal?: AbortSignal,
): Promise<DocumentPresignResponse> {
  return apiClient<DocumentPresignResponse>('/owner/documents/presign', {
    method: 'POST',
    body: payload,
    bearer,
    ...(signal ? { signal } : {}),
  });
}

export async function uploadDocumentDirectToR2(
  uploadUrl: string,
  bytes: Uint8Array,
  contentType: AllowedDocumentContentType,
  options?: { signal?: AbortSignal; transport?: typeof fetch },
): Promise<void> {
  const url = validateStorageUploadUrl(uploadUrl);
  if (!bytes.byteLength || bytes.byteLength > MAX_VERIFICATION_DOCUMENT_BYTES) {
    throw new ApiError('INVALID_DOCUMENT_SIZE', 'File must be between 1 byte and 5 MB.');
  }
  const fetchImpl = options?.transport ?? expoFetch;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options?.signal?.aborted) abort();
  else options?.signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, 120000);
  try {
    const res = await fetchImpl(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(bytes.byteLength),
        ...(signsIfNoneMatch(url) ? { 'If-None-Match': '*' } : {}),
      },
      credentials: 'omit',
      redirect: 'error',
      body: bytes as Uint8Array<ArrayBuffer>,
      signal: controller.signal,
    });

    if (res.redirected || (res.url && new URL(res.url).origin !== new URL(uploadUrl).origin)) {
      throw new ApiError('REDIRECT_REJECTED', 'Storage redirect rejected.');
    }
    if (res.status === 412) {
      throw new ApiError(
        'UPLOAD_PRECONDITION_FAILED',
        'This upload link has already been used. Please choose the file again to get a new link.',
        412,
      );
    }
    if (res.status === 403) {
      throw new ApiError(
        'UPLOAD_URL_EXPIRED',
        'The upload link expired or was rejected. Please try uploading again.',
        403,
      );
    }
    if (!res.ok) {
      throw new ApiError(
        'STORAGE_UPLOAD_FAILED',
        `Document upload failed (${res.status}). Please try again.`,
        res.status,
      );
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('STORAGE_UPLOAD_FAILED', 'Upload interrupted. Please try again.');
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', abort);
  }
}

export async function confirmOwnerDocument(
  payload: {
    storage_key: string;
    doc_type: DocumentType;
    upload_token: string;
  },
  bearer: string,
  signal?: AbortSignal,
): Promise<VerificationDocument> {
  return apiClient<VerificationDocument>('/owner/documents', {
    method: 'POST',
    body: payload,
    bearer,
    ...(signal ? { signal } : {}),
  });
}

export function useOwnHostApplication(
  userId: string | undefined,
  sessionGeneration: number,
  getBearer: () => string,
) {
  return useQuery({
    queryKey: ['owner', 'host-application', userId ?? null, sessionGeneration],
    queryFn: ({ signal }) => getOwnHostApplication(getBearer(), signal),
    enabled: Boolean(userId),
    retry: false,
  });
}
