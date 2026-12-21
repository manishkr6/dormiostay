import { useSyncExternalStore } from 'react';
import { ApiError } from './api-client';
import type { AllowedPropertyImageMime, PickedPhotoAsset } from './property-images-api';
import { canonicalId } from './response-validation';
import { onSessionEnd } from './session-end';

/**
 * Reactive session-scoped Owner state keyed by `(ownerId, sessionGeneration)`.
 * Authorization refusal and `opEpoch` are shared by every Owner screen (T-23M); see `owner-access`.
 * Tracks authorization refusal, operation epoch (`opEpoch`), pending/uncertain
 * create & room locks, photo capacity reservations, and confirm-retry queues
 * across remounts while isolating accounts and re-logins.
 */

export type PhotoQueueStatus =
  | 'validation_error'
  | 'uploading'
  | 'confirming'
  | 'upload_failed'
  | 'confirm_failed'
  | 'confirm_uncertain';

export interface PersistedPhotoQueueItem {
  localId: string;
  asset: PickedPhotoAsset;
  contentType?: AllowedPropertyImageMime | undefined;
  sizeBytes?: number | undefined;
  fileName: string;
  status: PhotoQueueStatus;
  progress: number;
  error?: string | undefined;
  altText: string;
  isCover: boolean;
  terminal?: boolean | undefined;
  confirmPayload?:
    | {
        upload_token: string;
        public_id: string;
        secure_url: string;
      }
    | undefined;
}

export interface WizardSessionState {
  opEpoch: number;
  createPending: boolean;
  createPendingOwnerInstance: string | null;
  createUncertain: boolean;
  createError: string | null;
  /** This and every other record by listing is keyed by the canonical listing id. */
  roomPendingByProperty: Record<string, boolean>;
  roomUncertainByProperty: Record<string, string | null>;
  refusedMessage: string | null;
  refusedCode: string | null;
  /** A recheck of a refusal is running. Content stays concealed while it runs. */
  accessCheckPending: boolean;
  /** The one automatic recheck was spent. Only an explicit Retry grants another. */
  autoAccessCheckUsed: boolean;
  reservedSlotsByProperty: Record<string, number>;
  photoQueueByProperty: Record<string, PersistedPhotoQueueItem[]>;
}

const DEFAULT_STATE: WizardSessionState = {
  opEpoch: 0,
  createPending: false,
  createPendingOwnerInstance: null,
  createUncertain: false,
  createError: null,
  roomPendingByProperty: {},
  roomUncertainByProperty: {},
  refusedMessage: null,
  refusedCode: null,
  accessCheckPending: false,
  autoAccessCheckUsed: false,
  reservedSlotsByProperty: {},
  photoQueueByProperty: {},
};

const sessionStore = new Map<string, WizardSessionState>();
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function scopeKey(ownerId: string, sessionGeneration: number): string {
  return `${ownerId}:${sessionGeneration}`;
}

function ensureState(ownerId: string, sessionGeneration: number): WizardSessionState {
  const key = scopeKey(ownerId, sessionGeneration);
  let state = sessionStore.get(key);
  if (!state) {
    state = { ...DEFAULT_STATE, opEpoch: 1 };
    sessionStore.set(key, state);
  }
  return state;
}

function updateState(
  ownerId: string,
  sessionGeneration: number,
  updater: (prev: WizardSessionState) => WizardSessionState,
): void {
  const key = scopeKey(ownerId, sessionGeneration);
  const prev = ensureState(ownerId, sessionGeneration);
  sessionStore.set(key, updater(prev));
  emitChange();
}

export function getWizardSessionState(
  ownerId: string,
  sessionGeneration: number,
): WizardSessionState {
  if (!ownerId) return DEFAULT_STATE;
  return ensureState(ownerId, sessionGeneration);
}

export function useWizardSession(ownerId: string, sessionGeneration: number): WizardSessionState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => getWizardSessionState(ownerId, sessionGeneration),
    () => getWizardSessionState(ownerId, sessionGeneration),
  );
}

export function isOperationOwned(
  ownerId: string,
  sessionGeneration: number,
  capturedEpoch: number,
): boolean {
  if (!ownerId) return false;
  const state = getWizardSessionState(ownerId, sessionGeneration);
  return !state.refusedMessage && state.opEpoch === capturedEpoch;
}

export function beginCreatePending(
  ownerId: string,
  sessionGeneration: number,
  instanceId: string,
): number {
  const state = ensureState(ownerId, sessionGeneration);
  const epoch = state.opEpoch;
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    createPending: true,
    createPendingOwnerInstance: instanceId,
    createUncertain: false,
    createError: null,
  }));
  return epoch;
}

export function markCreateInterruptedOnUnmount(
  ownerId: string,
  sessionGeneration: number,
  instanceId: string,
): void {
  if (!ownerId) return;
  const state = getWizardSessionState(ownerId, sessionGeneration);
  if (state.createPending && state.createPendingOwnerInstance === instanceId) {
    updateState(ownerId, sessionGeneration, (prev) => ({
      ...prev,
      createPending: false,
      createPendingOwnerInstance: null,
      createUncertain: true,
      createError:
        'Draft creation was interrupted before completion. Reconcile your listings before creating another draft.',
    }));
  }
}

export function resolveCreateOutcome(
  ownerId: string,
  sessionGeneration: number,
  outcome:
    | { status: 'confirmed' }
    | { status: 'rejected'; errorMessage: string }
    | { status: 'uncertain'; errorMessage: string },
): void {
  updateState(ownerId, sessionGeneration, (prev) => {
    if (outcome.status === 'confirmed' || outcome.status === 'rejected') {
      return {
        ...prev,
        createPending: false,
        createPendingOwnerInstance: null,
        createUncertain: false,
        createError: null,
      };
    }
    return {
      ...prev,
      createPending: false,
      createPendingOwnerInstance: null,
      createUncertain: true,
      createError: outcome.errorMessage,
    };
  });
}

export function clearCreateUncertainOnRecovery(ownerId: string, sessionGeneration: number): void {
  const state = getWizardSessionState(ownerId, sessionGeneration);
  if (state.createPending) return;
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    createPending: false,
    createPendingOwnerInstance: null,
    createUncertain: false,
    createError: null,
  }));
}

export function setRoomPending(
  ownerId: string,
  sessionGeneration: number,
  propertyId: string,
  pending: boolean,
): void {
  const key = canonicalId(propertyId);
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    roomPendingByProperty: {
      ...prev.roomPendingByProperty,
      [key]: pending,
    },
  }));
}

export function setRoomUncertain(
  ownerId: string,
  sessionGeneration: number,
  propertyId: string,
  errorMessage: string | null,
): void {
  const key = canonicalId(propertyId);
  updateState(ownerId, sessionGeneration, (prev) => {
    const next = { ...prev.roomUncertainByProperty };
    if (errorMessage === null) {
      delete next[key];
    } else {
      next[key] = errorMessage;
    }
    return {
      ...prev,
      roomPendingByProperty: {
        ...prev.roomPendingByProperty,
        [key]: false,
      },
      roomUncertainByProperty: next,
    };
  });
}

export function setWizardRefused(
  ownerId: string,
  sessionGeneration: number,
  message: string | null,
  code: string | null = null,
): void {
  if (!ownerId) return;
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    opEpoch: prev.opEpoch + 1,
    refusedMessage: message,
    refusedCode: message === null ? null : code,
    accessCheckPending: false,
  }));
}

/** Makes every outstanding operation obsolete without showing a refusal (approval withdrawn). */
export function endOwnerOperations(ownerId: string, sessionGeneration: number): void {
  if (!ownerId) return;
  updateState(ownerId, sessionGeneration, (prev) => ({ ...prev, opEpoch: prev.opEpoch + 1 }));
}

/**
 * Makes every operation of an ended session obsolete. Entries are kept, because a recreated one
 * would start at an epoch that an old operation may have captured.
 */
onSessionEnd(() => {
  for (const [key, state] of sessionStore)
    sessionStore.set(key, { ...state, opEpoch: state.opEpoch + 1, accessCheckPending: false });
  emitChange();
});

/**
 * Claims the single recheck of a refusal, or returns null when there is nothing to check, one is
 * already running, or the automatic one was spent. The claim is synchronous, so several mounted
 * Owner screens cannot start more than one.
 */
export function beginAccessCheck(
  ownerId: string,
  sessionGeneration: number,
  automatic: boolean,
): number | null {
  const state = getWizardSessionState(ownerId, sessionGeneration);
  if (!ownerId || !state.refusedMessage || state.accessCheckPending) return null;
  if (automatic && state.autoAccessCheckUsed) return null;
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    accessCheckPending: true,
    autoAccessCheckUsed: automatic,
  }));
  return state.opEpoch;
}

/** Ends a recheck. Restores access only when the check was claimed for the current refusal. */
export function finishAccessCheck(
  ownerId: string,
  sessionGeneration: number,
  epoch: number,
  outcome:
    | { status: 'restored' }
    | { status: 'refused'; message: string; code: string | null }
    /** The session itself was being checked, so nothing was learned about the refusal. */
    | { status: 'interrupted' },
): boolean {
  const state = getWizardSessionState(ownerId, sessionGeneration);
  if (!state.accessCheckPending || state.opEpoch !== epoch) return false;
  if (outcome.status === 'interrupted') {
    // The automatic recheck was not used up: it may run again once the session is confirmed.
    updateState(ownerId, sessionGeneration, (prev) => ({
      ...prev,
      accessCheckPending: false,
      autoAccessCheckUsed: false,
    }));
    return true;
  }
  updateState(ownerId, sessionGeneration, (prev) =>
    outcome.status === 'refused'
      ? {
          ...prev,
          accessCheckPending: false,
          refusedMessage: outcome.message,
          refusedCode: outcome.code,
        }
      : {
          ...prev,
          opEpoch: prev.opEpoch + 1,
          accessCheckPending: false,
          refusedMessage: null,
          refusedCode: null,
          photoQueueByProperty: settleInterruptedPhotos(prev.photoQueueByProperty),
        },
  );
  return true;
}

/**
 * The refusal unmounted the photo step and made its work obsolete, so nothing will settle these
 * items any more. Create and room locks are not touched: they keep their own recovery.
 */
function settleInterruptedPhotos(
  queues: Record<string, PersistedPhotoQueueItem[]>,
): Record<string, PersistedPhotoQueueItem[]> {
  return Object.fromEntries(
    Object.entries(queues).map(([propertyId, queue]) => [
      propertyId,
      queue.map((item): PersistedPhotoQueueItem => {
        if (item.status === 'uploading')
          return {
            ...item,
            status: 'upload_failed',
            error: 'Upload was interrupted. Retry to upload this photo again.',
          };
        if (item.status === 'confirming')
          return {
            ...item,
            status: 'confirm_uncertain',
            error: 'Confirmation was interrupted. Refresh the listing before retrying.',
          };
        return item;
      }),
    ]),
  );
}

export function reservePhotoSlots(
  ownerId: string,
  sessionGeneration: number,
  propertyId: string,
  requestedSlots: number,
  maxCapacity: number,
  persistedCount: number,
): { granted: number; opEpoch: number } {
  const key = canonicalId(propertyId);
  const state = getWizardSessionState(ownerId, sessionGeneration);
  if (state.refusedMessage) return { granted: 0, opEpoch: state.opEpoch };
  const queueCount = (state.photoQueueByProperty[key] ?? []).filter(
    (q) => q.status !== 'validation_error',
  ).length;
  const reserved = state.reservedSlotsByProperty[key] ?? 0;
  const available = Math.max(0, maxCapacity - persistedCount - queueCount - reserved);
  const granted = Math.min(Math.max(0, requestedSlots), available);
  if (granted > 0) {
    updateState(ownerId, sessionGeneration, (prev) => ({
      ...prev,
      reservedSlotsByProperty: {
        ...prev.reservedSlotsByProperty,
        [key]: (prev.reservedSlotsByProperty[key] ?? 0) + granted,
      },
    }));
  }
  return { granted, opEpoch: state.opEpoch };
}

export function releasePhotoSlots(
  ownerId: string,
  sessionGeneration: number,
  propertyId: string,
  count: number,
): void {
  const key = canonicalId(propertyId);
  if (count <= 0 || !ownerId) return;
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    reservedSlotsByProperty: {
      ...prev.reservedSlotsByProperty,
      [key]: Math.max(0, (prev.reservedSlotsByProperty[key] ?? 0) - count),
    },
  }));
}

export function setPropertyPhotoQueue(
  ownerId: string,
  sessionGeneration: number,
  propertyId: string,
  updater: (prev: PersistedPhotoQueueItem[]) => PersistedPhotoQueueItem[],
): void {
  const key = canonicalId(propertyId);
  if (!ownerId) return;
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    photoQueueByProperty: {
      ...prev.photoQueueByProperty,
      [key]: updater(prev.photoQueueByProperty[key] ?? []),
    },
  }));
}

const ACCOUNT_WIDE_DENIAL_CODES = new Set([
  'UNAUTHORIZED',
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_BANNED',
  'ACCOUNT_DISABLED',
  'FORBIDDEN_ROLE',
  'OWNER_NOT_APPROVED',
  'OWNER_APPROVAL_REQUIRED',
  'EMAIL_NOT_VERIFIED',
  'ADMIN_NATIVE_ACCESS_DISALLOWED',
  'INVALID_CREDENTIAL',
]);

export function isAccountWideDenial(err: unknown): err is ApiError {
  if (!(err instanceof ApiError)) return false;
  if (err.status === 401) return true;
  return err.status === 403 && ACCOUNT_WIDE_DENIAL_CODES.has(err.code);
}

export function isPreDispatchLocalError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    [
      'NOT_CONFIGURED',
      'INVALID_PATH',
      'INVALID_TIMEOUT',
      'INVALID_CREDENTIAL',
      'INVALID_BODY',
    ].includes(err.code)
  );
}

export function isUncertainWriteError(err: unknown): boolean {
  if (isPreDispatchLocalError(err)) return false;
  if (!(err instanceof ApiError)) return true;
  if (err.status === 0 || err.status >= 500) return true;
  return (
    err.code === 'TIMEOUT' ||
    err.code === 'REQUEST_TIMEOUT' ||
    err.code === 'NETWORK_ERROR' ||
    err.code === 'INVALID_RESPONSE'
  );
}

export function clearWizardSessionStore(): void {
  sessionStore.clear();
  emitChange();
}
