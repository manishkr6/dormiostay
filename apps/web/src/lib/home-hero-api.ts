import { useQuery } from '@tanstack/react-query';
import { apiClient } from './api-client';

export type HomeHeroMediaType = 'image' | 'video';
export type HomeHeroTargetPlatform = 'all' | 'web' | 'mobile';
export type HomeHeroClientPlatform = 'web' | 'mobile';
export type HomeHeroThemeStatus = 'active_now' | 'scheduled' | 'expired' | 'inactive';

export const HERO_TITLE_MAX = 100;
export const HERO_GREETING_MAX = 60;
export const HERO_BADGE_MAX = 24;
export const HERO_OVERLAY_MIN = 0.2;
export const HERO_OVERLAY_MAX = 0.75;
export const HERO_OVERLAY_DEFAULT = 0.42;

export const MAX_HERO_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_HERO_VIDEO_BYTES = 15 * 1024 * 1024;

export const ALLOWED_HERO_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const ALLOWED_HERO_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const;

export interface PublicHomeHeroTheme {
  id: string;
  title: string;
  media_type: HomeHeroMediaType;
  effective_media_url: string;
  effective_poster_url: string | null;
  greeting_prefix: string | null;
  badge_text: string | null;
  overlay_opacity: number;
  target_platform: HomeHeroTargetPlatform;
  starts_at: string | null;
  ends_at: string | null;
  priority: number;
  updated_at: string;
}

export interface PublicHomeHeroResponse {
  theme: PublicHomeHeroTheme | null;
}

export interface AdminHomeHeroTheme {
  id: string;
  title: string;
  media_type: HomeHeroMediaType;
  media_url: string;
  poster_url: string | null;
  mobile_media_url: string | null;
  mobile_poster_url: string | null;
  greeting_prefix: string | null;
  badge_text: string | null;
  overlay_opacity: number;
  target_platform: HomeHeroTargetPlatform;
  starts_at: string | null;
  ends_at: string | null;
  priority: number;
  is_active: boolean;
  status: HomeHeroThemeStatus;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminHomeHeroThemeListResponse {
  items: AdminHomeHeroTheme[];
}

export interface HomeHeroThemeCreatePayload {
  title: string;
  media_type: HomeHeroMediaType;
  media_url: string;
  poster_url: string | null;
  mobile_media_url: string | null;
  mobile_poster_url: string | null;
  greeting_prefix: string | null;
  badge_text: string | null;
  overlay_opacity: number;
  target_platform: HomeHeroTargetPlatform;
  starts_at: string | null;
  ends_at: string | null;
  priority: number;
  is_active: boolean;
}

export type HomeHeroThemeUpdatePayload = Partial<HomeHeroThemeCreatePayload>;

export interface HomeHeroDeleteResponse {
  id: string;
  deleted_at: string;
}

export interface HomeHeroUploadParamsResponse {
  cloud_name: string;
  api_key: string;
  timestamp: number;
  signature: string;
  upload_url: string;
  folder: string;
  public_id: string;
  expected_public_id: string;
  resource_type: HomeHeroMediaType;
  allowed_formats: string[];
  max_file_size: number;
  delivery_transform: string;
  expires_in: number;
}

export interface HeroCloudinaryUploadResult {
  public_id: string;
  secure_url: string;
}

export function clampOverlayOpacity(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return HERO_OVERLAY_DEFAULT;
  return Math.min(HERO_OVERLAY_MAX, Math.max(HERO_OVERLAY_MIN, value));
}

const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * Convert a `datetime-local` value interpreted as IST (Asia/Kolkata, UTC+05:30)
 * into a UTC ISO-8601 string, or `null` when blank.
 */
export function istInputToUtcIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const [, y, m, d, hh, mm] = match;
  const utcMs =
    Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm)) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

/**
 * Convert a UTC ISO-8601 timestamp into a `datetime-local` string in IST (`YYYY-MM-DDTHH:mm`).
 */
export function utcIsoToIstInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
}

const IST_DISPLAY_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${IST_DISPLAY_FORMATTER.format(date)} IST`;
}

export function validateHeroFile(
  file: Pick<File, 'type' | 'size'>,
  mediaType: HomeHeroMediaType,
): string | null {
  if (mediaType === 'video') {
    if (
      !ALLOWED_HERO_VIDEO_MIME_TYPES.includes(
        file.type as (typeof ALLOWED_HERO_VIDEO_MIME_TYPES)[number],
      )
    ) {
      return 'Only MP4 or WebM video files are allowed.';
    }
    if (file.size <= 0 || file.size > MAX_HERO_VIDEO_BYTES) {
      return 'Video size must be between 1 byte and 15 MB.';
    }
    return null;
  }

  if (
    !ALLOWED_HERO_IMAGE_MIME_TYPES.includes(
      file.type as (typeof ALLOWED_HERO_IMAGE_MIME_TYPES)[number],
    )
  ) {
    return 'Only JPG, PNG, or WebP images are allowed.';
  }
  if (file.size <= 0 || file.size > MAX_HERO_IMAGE_BYTES) {
    return 'Image size must be between 1 byte and 5 MB.';
  }
  return null;
}

export function assertTrustedHeroUploadUrl(
  uploadUrl: string,
  cloudName: string,
  resourceType: HomeHeroMediaType,
): void {
  if (
    !/^[a-zA-Z0-9_-]{1,64}$/.test(cloudName) ||
    uploadUrl !== `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`
  ) {
    throw new Error('Untrusted Cloudinary upload destination.');
  }
}

export async function fetchPublicHomeHero(
  platform: HomeHeroClientPlatform = 'web',
  signal?: AbortSignal,
): Promise<PublicHomeHeroTheme | null> {
  const response = await apiClient<PublicHomeHeroResponse>(
    `/public/home-hero?platform=${encodeURIComponent(platform)}`,
    { ...(signal ? { signal } : {}) },
  );
  return response?.theme ?? null;
}

export function usePublicHomeHero(platform: HomeHeroClientPlatform = 'web') {
  return useQuery({
    queryKey: ['public', 'home-hero', platform],
    queryFn: ({ signal }) => fetchPublicHomeHero(platform, signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export async function listAdminHomeHeroThemes(
  signal?: AbortSignal,
): Promise<AdminHomeHeroThemeListResponse> {
  return apiClient<AdminHomeHeroThemeListResponse>('/admin/home-hero-themes', {
    ...(signal ? { signal } : {}),
  });
}

export async function requestHomeHeroUploadParams(
  mediaType: HomeHeroMediaType,
  signal?: AbortSignal,
): Promise<HomeHeroUploadParamsResponse> {
  return apiClient<HomeHeroUploadParamsResponse>('/admin/home-hero-themes/upload-params', {
    method: 'POST',
    body: { media_type: mediaType },
    ...(signal ? { signal } : {}),
  });
}

export async function createAdminHomeHeroTheme(
  payload: HomeHeroThemeCreatePayload,
  signal?: AbortSignal,
): Promise<AdminHomeHeroTheme> {
  return apiClient<AdminHomeHeroTheme>('/admin/home-hero-themes', {
    method: 'POST',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function updateAdminHomeHeroTheme(
  id: string,
  payload: HomeHeroThemeUpdatePayload,
  signal?: AbortSignal,
): Promise<AdminHomeHeroTheme> {
  return apiClient<AdminHomeHeroTheme>(`/admin/home-hero-themes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function deleteAdminHomeHeroTheme(
  id: string,
  signal?: AbortSignal,
): Promise<HomeHeroDeleteResponse> {
  return apiClient<HomeHeroDeleteResponse>(`/admin/home-hero-themes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    ...(signal ? { signal } : {}),
  });
}

/**
 * Direct browser upload to Cloudinary matching Phase 1 `create_hero_upload_authorization`
 * signed parameters verbatim (`allowed_formats`, `folder`, `overwrite`, `public_id`,
 * `timestamp`, `unique_filename`, `use_filename`).
 */
export function uploadHeroMediaToCloudinary(
  params: HomeHeroUploadParamsResponse,
  file: File,
  options?: {
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  },
): Promise<HeroCloudinaryUploadResult> {
  assertTrustedHeroUploadUrl(params.upload_url, params.cloud_name, params.resource_type);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', params.upload_url);
    xhr.withCredentials = false;

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(100, Math.max(0, Math.round((event.loaded / event.total) * 100)));
        options?.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      options?.signal?.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as HeroCloudinaryUploadResult;
          if (
            !parsed ||
            typeof parsed.public_id !== 'string' ||
            typeof parsed.secure_url !== 'string'
          ) {
            reject(new Error('Upload returned an invalid response.'));
            return;
          }
          options?.onProgress?.(100);
          resolve(parsed);
        } catch {
          reject(new Error('Upload returned an invalid response.'));
        }
        return;
      }
      reject(new Error('Upload to media storage failed. Please try again.'));
    };

    xhr.onerror = () => {
      options?.signal?.removeEventListener('abort', onAbort);
      reject(new Error('Network error while uploading media.'));
    };

    xhr.onabort = () => {
      options?.signal?.removeEventListener('abort', onAbort);
      reject(new DOMException('Aborted', 'AbortError'));
    };

    const formData = new FormData();
    formData.append('api_key', params.api_key);
    formData.append('timestamp', String(params.timestamp));
    formData.append('signature', params.signature);
    formData.append('folder', params.folder);
    formData.append('public_id', params.public_id);
    formData.append('allowed_formats', params.allowed_formats.join(','));
    formData.append('overwrite', 'false');
    formData.append('unique_filename', 'false');
    formData.append('use_filename', 'false');
    formData.append('file', file);
    xhr.send(formData);
  });
}
