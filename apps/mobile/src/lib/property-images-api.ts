import { z } from 'zod';
import { ApiError } from './api-client';
import { apiClient } from './client';
import {
  listingPhotoPath,
  propertyImageSchema,
  type PropertyImageRecord,
} from './owner-properties-api';
import { checkResponse, isSameId } from './response-validation';

export const MAX_PROPERTY_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_PROPERTY_IMAGES = 12;

export const ALLOWED_PROPERTY_IMAGE_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
  'image/gif',
  'image/bmp',
  'image/tiff',
] as const;
export type AllowedPropertyImageMime = (typeof ALLOWED_PROPERTY_IMAGE_MIME)[number];

const PHOTO_MIME_ALIASES: Record<string, AllowedPropertyImageMime> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-ms-bmp': 'image/bmp',
  'image/x-bmp': 'image/bmp',
  'image/heic-sequence': 'image/heic',
  'image/heif-sequence': 'image/heif',
  'image/x-tiff': 'image/tiff',
};

const PHOTO_EXT_TO_MIME: Record<string, AllowedPropertyImageMime> = {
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

export interface PickedPhotoAsset {
  uri: string;
  fileName: string;
  mimeType: string | null;
  fileSize: number | null;
  width: number | null;
  height: number | null;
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
  bytes?: number;
  format?: string;
  width?: number;
  height?: number;
}

export interface PropertyImageConfirmPayload {
  upload_token: string;
  alt_text: string;
  is_cover: boolean;
  public_id?: string | undefined;
  secure_url?: string | undefined;
}

export type PhotoValidationResult =
  | {
      ok: true;
      contentType: AllowedPropertyImageMime;
      sizeBytes?: number | undefined;
      fileName: string;
    }
  | {
      ok: false;
      error: string;
    };

function resolvePhotoContentType(asset: Pick<PickedPhotoAsset, 'mimeType' | 'fileName'>) {
  const fileName = (asset.fileName ?? '').trim().toLowerCase();
  const extMatch = /\.([a-z0-9]+)$/.exec(fileName);
  const ext = extMatch?.[1] ?? '';
  const normalizedMime = asset.mimeType?.toLowerCase().trim() ?? '';

  if (normalizedMime === 'image/svg+xml' || ext === 'svg' || ext === 'svgz') {
    return null;
  }
  if ((ALLOWED_PROPERTY_IMAGE_MIME as readonly string[]).includes(normalizedMime)) {
    return normalizedMime as AllowedPropertyImageMime;
  }
  if (normalizedMime in PHOTO_MIME_ALIASES) {
    return PHOTO_MIME_ALIASES[normalizedMime] ?? null;
  }
  if (
    (!normalizedMime || normalizedMime === 'application/octet-stream') &&
    ext in PHOTO_EXT_TO_MIME
  ) {
    return PHOTO_EXT_TO_MIME[ext] ?? null;
  }
  return null;
}

export function validateSelectedPhoto(asset: PickedPhotoAsset): PhotoValidationResult {
  const contentType = resolvePhotoContentType(asset);
  if (!contentType) {
    return {
      ok: false,
      error: 'Please choose a regular photo file (not a video, PDF, or SVG).',
    };
  }

  let sizeBytes: number | undefined;
  if (asset.fileSize !== null && asset.fileSize !== undefined) {
    if (!Number.isFinite(asset.fileSize) || asset.fileSize <= 0) {
      return {
        ok: false,
        error: "We couldn't read this photo. Please try a different photo.",
      };
    }
    if (asset.fileSize > MAX_PROPERTY_IMAGE_BYTES) {
      return {
        ok: false,
        error: 'This photo is larger than 10 MB. Please choose a smaller photo or retake it.',
      };
    }
    sizeBytes = asset.fileSize;
  }

  if (asset.width !== null && asset.width !== undefined) {
    if (!Number.isFinite(asset.width) || asset.width <= 0) {
      return {
        ok: false,
        error: "We couldn't read this photo. Please try a different photo.",
      };
    }
  }
  if (asset.height !== null && asset.height !== undefined) {
    if (!Number.isFinite(asset.height) || asset.height <= 0) {
      return {
        ok: false,
        error: "We couldn't read this photo. Please try a different photo.",
      };
    }
  }

  return {
    ok: true,
    contentType,
    sizeBytes,
    fileName: asset.fileName || 'property-photo',
  };
}

export function assertTrustedCloudinaryUploadUrl(uploadUrl: string, cloudName: string): void {
  if (
    !/^[a-zA-Z0-9_-]{1,64}$/.test(cloudName) ||
    uploadUrl !== `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`
  ) {
    throw new Error('Untrusted Cloudinary upload destination.');
  }
}

export function classifyPhotoApiError(err: unknown): {
  kind: 'token_expired' | 'capacity' | 'not_found' | 'invalid_asset' | 'uncertain' | 'other';
  message: string;
} {
  if (err instanceof ApiError) {
    if (
      err.code === 'UPLOAD_TOKEN_EXPIRED' ||
      err.code === 'INVALID_UPLOAD_TOKEN' ||
      err.status === 410
    ) {
      return {
        kind: 'token_expired',
        message: 'Upload session expired. Please re-select and upload this photo again.',
      };
    }
    if (err.code === 'MAX_IMAGES_EXCEEDED' || err.code === 'PROPERTY_IMAGE_LIMIT_REACHED') {
      return {
        kind: 'capacity',
        message: 'Maximum 12 active photos allowed for this listing.',
      };
    }
    if (
      err.status === 404 ||
      err.code === 'IMAGE_NOT_FOUND' ||
      err.code === 'IMAGE_REMOVED' ||
      err.code === 'PROPERTY_NOT_FOUND'
    ) {
      return {
        kind: 'not_found',
        message: err.message || 'That photo or listing could not be found.',
      };
    }
    if (err.status === 400 || err.status === 422) {
      return {
        kind: 'invalid_asset',
        message: err.message || 'Photo could not be accepted.',
      };
    }
    if (
      err.status === 0 ||
      err.status >= 500 ||
      err.code === 'TIMEOUT' ||
      err.code === 'REQUEST_TIMEOUT' ||
      err.code === 'NETWORK_ERROR' ||
      err.code === 'INVALID_RESPONSE'
    ) {
      return {
        kind: 'uncertain',
        message:
          'Confirmation outcome is uncertain. Refresh the listing before retrying so duplicate photo records are not created.',
      };
    }
    return { kind: 'other', message: err.message };
  }
  return {
    kind: 'other',
    message: err instanceof Error ? err.message : 'Photo operation failed.',
  };
}

export async function signPropertyImage(
  bearer: string,
  propertyId: string,
  payload: { content_type: AllowedPropertyImageMime; size_bytes?: number | undefined },
  signal?: AbortSignal,
): Promise<PropertyImageSignResponse> {
  return apiClient<PropertyImageSignResponse>(`/owner/properties/${propertyId}/images/sign`, {
    method: 'POST',
    bearer,
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export function uploadToCloudinary(
  signData: PropertyImageSignResponse,
  file: { uri: string; name: string; type: AllowedPropertyImageMime },
  options?: {
    onProgress?: (pct: number) => void;
    signal?: AbortSignal;
  },
): Promise<CloudinaryUploadResult> {
  assertTrustedCloudinaryUploadUrl(signData.upload_url, signData.cloud_name);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      xhr.abort();
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        reject(new Error('Upload cancelled'));
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.open('POST', signData.upload_url);
    xhr.withCredentials = false;

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(100, Math.max(0, Math.round((event.loaded / event.total) * 100)));
        options?.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      settled = true;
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
      settled = true;
      options?.signal?.removeEventListener('abort', onAbort);
      reject(new Error("That file couldn't be uploaded."));
    };

    xhr.onabort = () => {
      settled = true;
      options?.signal?.removeEventListener('abort', onAbort);
      const err = new Error('Upload cancelled');
      err.name = 'AbortError';
      reject(err);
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
    formData.append('file', {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as unknown as Blob);

    xhr.send(formData);
  });
}

export async function confirmPropertyImage(
  bearer: string,
  propertyId: string,
  payload: PropertyImageConfirmPayload,
  signal?: AbortSignal,
): Promise<PropertyImageRecord> {
  return apiClient<PropertyImageRecord>(`/owner/properties/${propertyId}/images`, {
    method: 'POST',
    bearer,
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

/**
 * Whether `image` is the visible photo of this listing made from the upload `publicId`, which may be
 * a full path or a leaf. Either way the stored path must be this listing's own, in full.
 */
export function isUploadedPhoto(
  image: PropertyImageRecord,
  propertyId: string,
  publicId: string,
): boolean {
  return (
    image.is_active &&
    isSameId(image.property_id, propertyId) &&
    image.cloudinary_public_id === listingPhotoPath(propertyId, publicId)
  );
}

const confirmedPhotoSchema = propertyImageSchema.extend({
  url: z.string().trim().min(1),
  alt_text: z.string(),
  sort_order: z.number().int().min(0),
});

/** Rejects a confirmation answer that is not the submitted upload as a photo of this listing. */
export function checkConfirmedPhoto(
  image: PropertyImageRecord,
  propertyId: string,
  publicId: string,
): PropertyImageRecord {
  return checkResponse(
    confirmedPhotoSchema.refine(() => isUploadedPhoto(image, propertyId, publicId)),
    image,
  );
}

export async function reorderPropertyImages(
  bearer: string,
  propertyId: string,
  imageIds: string[],
  signal?: AbortSignal,
): Promise<PropertyImageRecord[]> {
  return apiClient<PropertyImageRecord[]>(`/owner/properties/${propertyId}/images/order`, {
    method: 'PUT',
    bearer,
    body: { image_ids: imageIds },
    ...(signal ? { signal } : {}),
  });
}

export async function updatePropertyImage(
  bearer: string,
  propertyId: string,
  imageId: string,
  payload: { alt_text?: string | undefined; is_cover?: boolean | undefined },
  signal?: AbortSignal,
): Promise<PropertyImageRecord> {
  return apiClient<PropertyImageRecord>(`/owner/properties/${propertyId}/images/${imageId}`, {
    method: 'PATCH',
    bearer,
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export async function deletePropertyImage(
  bearer: string,
  propertyId: string,
  imageId: string,
  signal?: AbortSignal,
): Promise<PropertyImageRecord[]> {
  return apiClient<PropertyImageRecord[]>(`/owner/properties/${propertyId}/images/${imageId}`, {
    method: 'DELETE',
    bearer,
    ...(signal ? { signal } : {}),
  });
}
