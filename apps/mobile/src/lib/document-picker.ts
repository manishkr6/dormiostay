import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import {
  ALLOWED_DOCUMENT_CONTENT_TYPES,
  MAX_VERIFICATION_DOCUMENT_BYTES,
  type AllowedDocumentContentType,
} from './host-application-api';

export interface SelectedVerificationDocument {
  uri: string;
  mimeType: AllowedDocumentContentType;
  size: number;
  isCacheCopy: boolean;
}

export type PickDocumentResult =
  | { status: 'selected'; file: SelectedVerificationDocument }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

function isCacheUri(uri: string): boolean {
  try {
    const cacheRoot = Paths.cache?.uri;
    if (!cacheRoot) return false;
    const root = cacheRoot.replace(/\/+$/, '') + '/DocumentPicker/';
    if (!uri.startsWith(root)) return false;
    // Expo creates a new generated basename in this directory on both platforms.
    const basename = uri.slice(root.length);
    if (/[?#]/.test(basename)) return false;
    return /^[a-zA-Z0-9_-]+(?:\.[^/\\]*)?$/u.test(decodeURIComponent(basename));
  } catch {
    return false;
  }
}

export function cleanupTemporaryDocumentCopy(uri: string | null | undefined): void {
  if (!uri || !isCacheUri(uri)) return;
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort cleanup of app cache copy only; never throw or touch original files.
  }
}

export async function readDocumentBytes(uri: string): Promise<Uint8Array> {
  const file = new File(uri);
  if (!file.exists) {
    throw new Error('Selected file is no longer accessible.');
  }
  if (!(file.size > 0 && file.size <= MAX_VERIFICATION_DOCUMENT_BYTES)) {
    throw new Error('File size must be between 1 byte and 5 MB.');
  }
  const bytes = await file.bytes();
  if (!bytes.byteLength || bytes.byteLength > MAX_VERIFICATION_DOCUMENT_BYTES) {
    throw new Error('File size must be between 1 byte and 5 MB.');
  }
  return bytes;
}

export async function pickVerificationDocument(): Promise<PickDocumentResult> {
  let result: DocumentPicker.DocumentPickerResult;
  try {
    result = await DocumentPicker.getDocumentAsync({
      type: [...ALLOWED_DOCUMENT_CONTENT_TYPES],
      copyToCacheDirectory: true,
      multiple: false,
    });
  } catch {
    return {
      status: 'error',
      message: 'Could not open the document picker. Please try again.',
    };
  }

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return { status: 'cancelled' };
  }

  const asset = result.assets[0];
  if (!asset?.uri) {
    return { status: 'error', message: 'Selected file could not be read.' };
  }

  const cacheCopy = isCacheUri(asset.uri);
  const rawMime = (asset.mimeType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_DOCUMENT_CONTENT_TYPES.includes(rawMime as AllowedDocumentContentType)) {
    if (cacheCopy) cleanupTemporaryDocumentCopy(asset.uri);
    return {
      status: 'error',
      message: 'Only PDF, JPG, or PNG files are allowed.',
    };
  }

  let resolvedSize = typeof asset.size === 'number' ? asset.size : 0;
  try {
    const file = new File(asset.uri);
    if (!file.exists) {
      return {
        status: 'error',
        message: 'Selected file is missing or inaccessible.',
      };
    }
    if (typeof file.size === 'number') {
      resolvedSize = file.size;
    }
  } catch {
    if (cacheCopy) cleanupTemporaryDocumentCopy(asset.uri);
    return {
      status: 'error',
      message: 'Selected file is missing or inaccessible.',
    };
  }

  if (
    !(resolvedSize > 0 && resolvedSize <= MAX_VERIFICATION_DOCUMENT_BYTES) ||
    (asset.size ?? 0) > MAX_VERIFICATION_DOCUMENT_BYTES
  ) {
    if (cacheCopy) cleanupTemporaryDocumentCopy(asset.uri);
    return {
      status: 'error',
      message: 'File size must be between 1 byte and 5 MB.',
    };
  }

  return {
    status: 'selected',
    file: {
      uri: asset.uri,
      mimeType: rawMime as AllowedDocumentContentType,
      size: resolvedSize,
      isCacheCopy: cacheCopy,
    },
  };
}
