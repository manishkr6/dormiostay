import { apiClient } from './api-client';

export type AllowedPropertyImageType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/heic'
  | 'image/heif'
  | 'image/avif'
  | 'image/gif'
  | 'image/bmp'
  | 'image/tiff';

export const ALLOWED_PROPERTY_IMAGE_TYPES: readonly AllowedPropertyImageType[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
  'image/gif',
  'image/bmp',
  'image/tiff',
];

const PROPERTY_IMAGE_MIME_ALIASES: Record<string, AllowedPropertyImageType> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-ms-bmp': 'image/bmp',
  'image/x-bmp': 'image/bmp',
  'image/heic-sequence': 'image/heic',
  'image/heif-sequence': 'image/heif',
  'image/x-tiff': 'image/tiff',
};

const PROPERTY_IMAGE_EXT_TO_MIME: Record<string, AllowedPropertyImageType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

export const PROPERTY_IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.heic,.heif,.avif,.gif,.bmp,.tif,.tiff';

export const MAX_PROPERTY_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_PROPERTY_IMAGES = 12;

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

export interface PropertyImageSignPayload {
  content_type: AllowedPropertyImageType;
  size_bytes: number;
}

export interface PropertyImageSignResponse {
  cloud_name: string;
  api_key: string;
  timestamp: number;
  signature: string;
  signature_algorithm: 'sha256';
  upload_url: string;
  folder: string;
  public_id: string;
  allowed_formats: string[];
  max_file_size: number;
  overwrite: boolean;
  upload_token: string;
  expires_in: number;
}

export interface CloudinaryUploadResult {
  public_id: string;
  secure_url: string;
  format?: string;
  bytes?: number;
  width?: number;
  height?: number;
}

export interface PropertyImageConfirmPayload {
  upload_token: string;
  alt_text: string;
  is_cover?: boolean;
  public_id?: string;
  secure_url?: string;
}

export function resolvePropertyImageContentType(
  file: Pick<File, 'type'> & { name?: string },
): AllowedPropertyImageType | null {
  const fileName = (file.name ?? '').trim().toLowerCase();
  const extMatch = /\.([a-z0-9]+)$/.exec(fileName);
  const ext = extMatch?.[1] ?? '';
  const mime = (file.type ?? '').trim().toLowerCase();

  if (mime === 'image/svg+xml' || ext === 'svg' || ext === 'svgz') {
    return null;
  }
  if (ALLOWED_PROPERTY_IMAGE_TYPES.includes(mime as AllowedPropertyImageType)) {
    return mime as AllowedPropertyImageType;
  }
  if (mime in PROPERTY_IMAGE_MIME_ALIASES) {
    return PROPERTY_IMAGE_MIME_ALIASES[mime] ?? null;
  }
  if ((!mime || mime === 'application/octet-stream') && ext in PROPERTY_IMAGE_EXT_TO_MIME) {
    return PROPERTY_IMAGE_EXT_TO_MIME[ext] ?? null;
  }
  return null;
}

export function validatePropertyImageFile(
  file: Pick<File, 'type' | 'size'> & { name?: string },
): string | null {
  if (!resolvePropertyImageContentType(file)) {
    return 'Please choose a regular photo file (not a video, PDF, or SVG).';
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return "We couldn't read this photo. Please try a different photo.";
  }
  if (file.size > MAX_PROPERTY_IMAGE_BYTES) {
    return 'This photo is larger than 10 MB. Please choose a smaller photo or retake it.';
  }
  return null;
}

export async function signPropertyImageUpload(
  propertyId: string,
  payload: PropertyImageSignPayload,
  signal?: AbortSignal,
): Promise<PropertyImageSignResponse> {
  return apiClient<PropertyImageSignResponse>(`/owner/properties/${propertyId}/images/sign`, {
    method: 'POST',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export function assertTrustedCloudinaryUploadUrl(uploadUrl: string, cloudName: string): void {
  if (
    !/^[a-zA-Z0-9_-]{1,64}$/.test(cloudName) ||
    uploadUrl !== `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`
  ) {
    throw new Error('Untrusted Cloudinary upload destination.');
  }
}

export function uploadToCloudinary(
  signData: PropertyImageSignResponse,
  file: File,
  options?: {
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  },
): Promise<CloudinaryUploadResult> {
  assertTrustedCloudinaryUploadUrl(signData.upload_url, signData.cloud_name);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', signData.upload_url);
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
          const parsed = JSON.parse(xhr.responseText) as CloudinaryUploadResult;
          if (
            !parsed ||
            typeof parsed.public_id !== 'string' ||
            typeof parsed.secure_url !== 'string'
          ) {
            reject(new Error("That file couldn't be uploaded."));
            return;
          }
          options?.onProgress?.(100);
          resolve(parsed);
        } catch {
          reject(new Error("That file couldn't be uploaded."));
        }
        return;
      }
      reject(new Error("That file couldn't be uploaded."));
    };

    xhr.onerror = () => {
      options?.signal?.removeEventListener('abort', onAbort);
      reject(new Error("That file couldn't be uploaded."));
    };

    xhr.onabort = () => {
      options?.signal?.removeEventListener('abort', onAbort);
      reject(new DOMException('Aborted', 'AbortError'));
    };

    const formData = new FormData();
    formData.append('api_key', signData.api_key);
    formData.append('timestamp', String(signData.timestamp));
    formData.append('signature', signData.signature);
    formData.append('folder', signData.folder);
    formData.append('public_id', signData.public_id);
    formData.append('allowed_formats', signData.allowed_formats.join(','));
    formData.append('overwrite', signData.overwrite ? 'true' : 'false');
    formData.append('unique_filename', 'false');
    formData.append('use_filename', 'false');
    formData.append('file', file);
    xhr.send(formData);
  });
}

export async function confirmPropertyImage(
  propertyId: string,
  payload: PropertyImageConfirmPayload,
  signal?: AbortSignal,
): Promise<PropertyImageRecord> {
  return apiClient<PropertyImageRecord>(`/owner/properties/${propertyId}/images`, {
    method: 'POST',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function reorderPropertyImages(
  propertyId: string,
  imageIds: string[],
  signal?: AbortSignal,
): Promise<PropertyImageRecord[]> {
  return apiClient<PropertyImageRecord[]>(`/owner/properties/${propertyId}/images/order`, {
    method: 'PUT',
    body: { image_ids: imageIds },
    ...(signal ? { signal } : {}),
  });
}

export async function updatePropertyImage(
  propertyId: string,
  imageId: string,
  payload: { alt_text?: string; is_cover?: boolean },
  signal?: AbortSignal,
): Promise<PropertyImageRecord> {
  return apiClient<PropertyImageRecord>(`/owner/properties/${propertyId}/images/${imageId}`, {
    method: 'PATCH',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function deletePropertyImage(
  propertyId: string,
  imageId: string,
  signal?: AbortSignal,
): Promise<PropertyImageRecord[]> {
  return apiClient<PropertyImageRecord[]>(`/owner/properties/${propertyId}/images/${imageId}`, {
    method: 'DELETE',
    ...(signal ? { signal } : {}),
  });
}
