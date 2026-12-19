import { useSyncExternalStore } from 'react';
import { ApiError } from './api-client';
import type { AllowedPropertyImageMime, PickedPhotoAsset } from './property-images-api';

/**
 * Reactive session-scoped wizard state keyed by `(ownerId, sessionGeneration)`.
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
  roomPendingByProperty: Record<string, boolean>;
  roomUncertainByProperty: Record<string, string | null>;
  refusedMessage: string | null;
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
    state = {
      opEpoch: 1,
      createPending: false,
      createPendingOwnerInstance: null,
      createUncertain: false,
      createError: null,
      roomPendingByProperty: {},
      roomUncertainByProperty: {},
      refusedMessage: null,
      reservedSlotsByProperty: {},
      photoQueueByProperty: {},
    };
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
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    roomPendingByProperty: {
      ...prev.roomPendingByProperty,
      [propertyId]: pending,
    },
  }));
}

export function setRoomUncertain(
  ownerId: string,
  sessionGeneration: number,
  propertyId: string,
  errorMessage: string | null,
): void {
  updateState(ownerId, sessionGeneration, (prev) => {
    const next = { ...prev.roomUncertainByProperty };
    if (errorMessage === null) {
      delete next[propertyId];
    } else {
      next[propertyId] = errorMessage;
    }
    return {
      ...prev,
      roomPendingByProperty: {
        ...prev.roomPendingByProperty,
        [propertyId]: false,
      },
      roomUncertainByProperty: next,
    };
  });
}

export function setWizardRefused(
  ownerId: string,
  sessionGeneration: number,
  message: string | null,
): void {
  if (!ownerId) return;
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    opEpoch: prev.opEpoch + 1,
    refusedMessage: message,
  }));
}

export function reservePhotoSlots(
  ownerId: string,
  sessionGeneration: number,
  propertyId: string,
  requestedSlots: number,
  maxCapacity: number,
  persistedCount: number,
): { granted: number; opEpoch: number } {
  const state = getWizardSessionState(ownerId, sessionGeneration);
  if (state.refusedMessage) return { granted: 0, opEpoch: state.opEpoch };
  const queueCount = (state.photoQueueByProperty[propertyId] ?? []).filter(
    (q) => q.status !== 'validation_error',
  ).length;
  const reserved = state.reservedSlotsByProperty[propertyId] ?? 0;
  const available = Math.max(0, maxCapacity - persistedCount - queueCount - reserved);
  const granted = Math.min(Math.max(0, requestedSlots), available);
  if (granted > 0) {
    updateState(ownerId, sessionGeneration, (prev) => ({
      ...prev,
      reservedSlotsByProperty: {
        ...prev.reservedSlotsByProperty,
        [propertyId]: (prev.reservedSlotsByProperty[propertyId] ?? 0) + granted,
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
  if (count <= 0 || !ownerId) return;
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    reservedSlotsByProperty: {
      ...prev.reservedSlotsByProperty,
      [propertyId]: Math.max(0, (prev.reservedSlotsByProperty[propertyId] ?? 0) - count),
    },
  }));
}

export function setPropertyPhotoQueue(
  ownerId: string,
  sessionGeneration: number,
  propertyId: string,
  updater: (prev: PersistedPhotoQueueItem[]) => PersistedPhotoQueueItem[],
): void {
  if (!ownerId) return;
  updateState(ownerId, sessionGeneration, (prev) => ({
    ...prev,
    photoQueueByProperty: {
      ...prev.photoQueueByProperty,
      [propertyId]: updater(prev.photoQueueByProperty[propertyId] ?? []),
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
  'INVALID_CREDENTIAL',
]);

export function isAccountWideDenial(err: unknown): boolean {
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
