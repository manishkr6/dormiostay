import { apiClient } from './api-client';

export type AllowedPropertyImageType = 'image/jpeg' | 'image/png' | 'image/webp';

export const ALLOWED_PROPERTY_IMAGE_TYPES: readonly AllowedPropertyImageType[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
];
export const MAX_PROPERTY_IMAGE_BYTES = 8 * 1024 * 1024;
export const MIN_PROPERTY_IMAGE_LONG_SIDE_PX = 800;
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

export function validatePropertyImageFile(file: Pick<File, 'type' | 'size'>): string | null {
  if (!ALLOWED_PROPERTY_IMAGE_TYPES.includes(file.type as AllowedPropertyImageType)) {
    return 'Only JPG, PNG, or WebP images are allowed.';
  }
  if (file.size <= 0 || file.size > MAX_PROPERTY_IMAGE_BYTES) {
    return 'Image size must be between 1 byte and 8 MB.';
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
