import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './api-client';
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

export function validateVerificationFile(file: Pick<File, 'type' | 'size'>): string | null {
  if (!ALLOWED_DOCUMENT_CONTENT_TYPES.includes(file.type as AllowedDocumentContentType)) {
    return 'Only PDF, JPG, or PNG files are allowed.';
  }
  if (file.size <= 0 || file.size > MAX_VERIFICATION_DOCUMENT_BYTES) {
    return 'File size must be between 1 byte and 5 MB.';
  }
  return null;
}

export async function getOwnHostApplication(signal?: AbortSignal): Promise<HostApplication | null> {
  const res = await apiClient<{ application: HostApplication | null }>('/owner/application', {
    ...(signal ? { signal } : {}),
  });
  return res.application;
}

export async function upsertOwnHostApplication(
  payload: HostApplicationUpsertPayload,
  signal?: AbortSignal,
): Promise<HostApplication> {
  return apiClient<HostApplication>('/owner/application', {
    method: 'POST',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function presignOwnerDocument(
  payload: {
    doc_type: DocumentType;
    content_type: AllowedDocumentContentType;
    size: number;
  },
  signal?: AbortSignal,
): Promise<DocumentPresignResponse> {
  return apiClient<DocumentPresignResponse>('/owner/documents/presign', {
    method: 'POST',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

const R2_HOST_RE = /^[a-z0-9-]+\.r2\.cloudflarestorage\.com$/;
const B2_HOST_RE = /^s3\.[a-z]+-[a-z]+-[0-9]{3}\.backblazeb2\.com$/;

/** Accepts nothing but the private storage that the API signs links for. */
export function parsePrivateStorageUrl(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !(R2_HOST_RE.test(url.hostname) || B2_HOST_RE.test(url.hostname))
  )
    throw new Error('Unexpected document destination.');
  return url;
}

/** Cloudflare R2 links sign `If-None-Match`; Backblaze B2 rejects it, so its links do not. */
function signsIfNoneMatch(url: URL): boolean {
  for (const [name, value] of url.searchParams)
    if (name.toLowerCase() === 'x-amz-signedheaders')
      return value.toLowerCase().split(';').includes('if-none-match');
  return false;
}

export async function uploadDocumentDirectToR2(
  uploadUrl: string,
  file: Blob,
  contentType: AllowedDocumentContentType,
  signal?: AbortSignal,
): Promise<void> {
  const url = parsePrivateStorageUrl(uploadUrl);
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      ...(signsIfNoneMatch(url) ? { 'If-None-Match': '*' } : {}),
    },
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
    body: file,
    signal: AbortSignal.any([AbortSignal.timeout(120000), ...(signal ? [signal] : [])]),
  });
  if (!res.ok) {
    throw new Error(`Document storage upload failed (${res.status}).`);
  }
}

export async function confirmOwnerDocument(
  payload: {
    storage_key: string;
    doc_type: DocumentType;
    upload_token: string;
  },
  signal?: AbortSignal,
): Promise<VerificationDocument> {
  return apiClient<VerificationDocument>('/owner/documents', {
    method: 'POST',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export function useOwnHostApplication(ownerId: string) {
  return useQuery({
    queryKey: ['owner', 'host-application', ownerId],
    queryFn: ({ signal }) => getOwnHostApplication(signal),
    retry: false,
  });
}

export function useUpsertHostApplicationMutation(ownerId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      payload,
      signal,
    }: {
      payload: HostApplicationUpsertPayload;
      signal: AbortSignal;
    }) => upsertOwnHostApplication(payload, signal),
    networkMode: 'always',
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['owner', 'host-application', ownerId] });
      void client.invalidateQueries({ queryKey: ['own-profile', ownerId] });
    },
  });
}
