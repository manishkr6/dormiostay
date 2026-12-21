import type { QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError } from './api-client';
import { getOwnerDashboard, ownerDashboardQueryKeys } from './owner-dashboard-api';
import { listOwnerProperties, ownerPropertyQueryKeys } from './owner-properties-api';
import {
  beginAccessCheck,
  finishAccessCheck,
  getWizardSessionState,
  isAccountWideDenial,
  isOperationOwned,
  setWizardRefused,
} from './owner-wizard-session';
import { getMyProfileApi, type OwnProfileResponse } from './profile-api';
import { apiId, checkResponse } from './response-validation';

/**
 * Authorization shared by every Owner screen of one session (T-23M).
 *
 * An account-wide refusal seen by any screen conceals all of them, drops their cached data and
 * makes outstanding reads and writes obsolete. Access returns only through `recheckOwnerAccess`.
 */

export interface OwnerScope {
  client: QueryClient;
  ownerId: string;
  sessionGeneration: number;
}

const REFUSED_MESSAGE = 'You do not have access to this account right now.';

export const ownerProfileQueryKey = (ownerId: string, sessionGeneration: number) =>
  ['owner-profile', ownerId, sessionGeneration] as const;

/** A response that belongs to an authorization that has since ended. */
export class ObsoleteOwnerResponseError extends Error {
  constructor() {
    super('This information is out of date. Please try again.');
    this.name = 'ObsoleteOwnerResponseError';
  }
}

/** The session is being checked, so no request was sent. */
export class OwnerCredentialUnavailableError extends Error {
  constructor() {
    super('Your session is being checked. Try again in a moment.');
    this.name = 'OwnerCredentialUnavailableError';
  }
}

type OwnerAccessClearedListener = (
  scope: OwnerScope,
  refusal?: { message: string; code: string | null },
) => void;

const clearedListeners = new Set<OwnerAccessClearedListener>();

/** Subscribes to Owner protected-data clear or account-wide refusal events. */
export function onOwnerAccessCleared(listener: OwnerAccessClearedListener): () => void {
  clearedListeners.add(listener);
  return () => {
    clearedListeners.delete(listener);
  };
}

export function removeProtectedOwnerData({ client, ownerId, sessionGeneration }: OwnerScope) {
  client.removeQueries({ queryKey: ownerPropertyQueryKeys.all(ownerId, sessionGeneration) });
  client.removeQueries({ queryKey: ownerDashboardQueryKeys.all(ownerId, sessionGeneration) });
  const scope = { client, ownerId, sessionGeneration };
  for (const listener of clearedListeners) {
    listener(scope);
  }
}

export function refuseOwnerAccess(scope: OwnerScope, message: string, code: string | null = null) {
  if (!scope.ownerId) return;
  setWizardRefused(scope.ownerId, scope.sessionGeneration, message || REFUSED_MESSAGE, code);
  clientRemoveAndNotify(scope, { message: message || REFUSED_MESSAGE, code });
}

function clientRemoveAndNotify(
  scope: OwnerScope,
  refusal: { message: string; code: string | null },
) {
  scope.client.removeQueries({
    queryKey: ownerPropertyQueryKeys.all(scope.ownerId, scope.sessionGeneration),
  });
  scope.client.removeQueries({
    queryKey: ownerDashboardQueryKeys.all(scope.ownerId, scope.sessionGeneration),
  });
  for (const listener of clearedListeners) {
    listener(scope, refusal);
  }
}

/**
 * Conceals all Owner screens if `error` refuses the whole account. A refusal of an operation from
 * an ended authorization is ignored, so it cannot undo a later recovery.
 */
export function refuseIfAccountDenied(
  scope: OwnerScope,
  capturedEpoch: number,
  error: unknown,
): boolean {
  if (!isAccountWideDenial(error)) return false;
  if (isOperationOwned(scope.ownerId, scope.sessionGeneration, capturedEpoch)) {
    refuseOwnerAccess(scope, error.message, error.code);
  }
  return true;
}

/** Takes the credential before anything is sent, so its failure never looks like a lost request. */
export function takeOwnerCredential(bearer: () => string | null): string {
  let token: string | null = null;
  try {
    token = bearer();
  } catch {
    // The provider throws while the session is being checked or has changed.
  }
  if (!token) throw new OwnerCredentialUnavailableError();
  return token;
}

/** Runs one private read. Its result is usable only while the same authorization is in force. */
export async function readOwnerData<T>(
  scope: OwnerScope,
  bearer: () => string | null,
  load: (token: string) => Promise<T>,
): Promise<T> {
  const { ownerId, sessionGeneration } = scope;
  const epoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
  const token = takeOwnerCredential(bearer);
  let result: T;
  try {
    result = await load(token);
  } catch (error) {
    refuseIfAccountDenied(scope, epoch, error);
    throw error;
  }
  if (!isOperationOwned(ownerId, sessionGeneration, epoch)) throw new ObsoleteOwnerResponseError();
  return result;
}

/** The profile that decides approval, only if it is the profile of the signed-in account. */
export async function readOwnerProfile(
  token: string,
  ownerId: string,
  signal?: AbortSignal,
): Promise<OwnProfileResponse> {
  const own = z.object({ account: z.object({ id: z.literal(ownerId) }) });
  return checkResponse(own, await getMyProfileApi(token, signal));
}

/** This Owner's listings can be read, and are identified as the server identifies them. */
async function verifyOwnListings(token: string, ownerId: string): Promise<void> {
  const identified = z.array(z.object({ id: apiId, rooms: z.array(z.object({ id: apiId })) }));
  checkResponse(identified, await listOwnerProperties(token, ownerId));
}

/**
 * Checks a refusal once. Approval alone is not enough: the listings and the dashboard must both be
 * readable again. Nothing these reads return is cached; each screen then loads its own data.
 */
export async function recheckOwnerAccess(
  scope: OwnerScope,
  auth: { bearer: () => string | null; refreshSession: () => Promise<unknown> },
  { automatic }: { automatic: boolean },
): Promise<void> {
  const { client, ownerId, sessionGeneration } = scope;
  const epoch = beginAccessCheck(ownerId, sessionGeneration, automatic);
  if (epoch === null) return;
  const { refusedMessage, refusedCode } = getWizardSessionState(ownerId, sessionGeneration);
  let token: string | null = null;
  // Nothing more is sent once the session ended or is being checked again. The credential is
  // taken anew after every wait, and never kept for a later request.
  const proceed = () => {
    if (getWizardSessionState(ownerId, sessionGeneration).opEpoch !== epoch)
      throw new ObsoleteOwnerResponseError();
    return takeOwnerCredential(auth.bearer);
  };
  try {
    token = proceed();
    const profile = await readOwnerProfile(token, ownerId);
    if (profile.account.owner_application_status !== 'approved')
      throw new ApiError(
        'OWNER_NOT_APPROVED',
        refusedCode === 'OWNER_NOT_APPROVED' && refusedMessage
          ? refusedMessage
          : 'Owner approval is required to manage properties.',
        403,
      );
    token = proceed();
    await Promise.all([getOwnerDashboard(token, { limit: 1 }), verifyOwnListings(token, ownerId)]);
    proceed();
    if (finishAccessCheck(ownerId, sessionGeneration, epoch, { status: 'restored' })) {
      removeProtectedOwnerData(scope);
      void client.invalidateQueries({ queryKey: ownerProfileQueryKey(ownerId, sessionGeneration) });
    }
  } catch (error) {
    if (error instanceof OwnerCredentialUnavailableError) {
      finishAccessCheck(ownerId, sessionGeneration, epoch, { status: 'interrupted' });
      return;
    }
    const denied = isAccountWideDenial(error);
    const current = finishAccessCheck(ownerId, sessionGeneration, epoch, {
      status: 'refused',
      // A failed check says nothing new about the account, so the original reason stays.
      message: (denied && error.message) || refusedMessage || REFUSED_MESSAGE,
      code: denied ? error.code : refusedCode,
    });
    // A repeated 401 means the session itself ended: let the provider confirm it and sign out.
    if (current && error instanceof ApiError && error.status === 401) {
      try {
        // Never touch a session that replaced the one this check was about.
        if (takeOwnerCredential(auth.bearer) === token) await auth.refreshSession();
      } catch {
        // The refusal stays visible with its Retry action.
      }
    }
  }
}
