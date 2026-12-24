import type { OwnerApplicationStatus } from './profile-api';

/**
 * Whether an Owner's host application is approved, as far as the app lock is concerned:
 * - `loading` and `error`: not known. Nothing opens on a guess.
 * - `locked`: not approved, whatever the state of the application.
 * - `approved`: every Owner tool and the public pages are available.
 *
 * Every screen keeps its own approval check underneath.
 */
export type OwnerStage = 'loading' | 'error' | 'locked' | 'approved';

const NOT_APPROVED = new Set(['OWNER_NOT_APPROVED', 'OWNER_APPROVAL_REQUIRED']);

export function ownerStage(access: {
  approved: boolean;
  refused: boolean;
  session: { refusedCode: string | null; accessCheckPending: boolean };
  profileQuery: {
    isError: boolean;
    isFetching: boolean;
    data?: { account: { owner_application_status: OwnerApplicationStatus | null } } | undefined;
  };
}): OwnerStage {
  if (access.approved) return 'approved';
  // The server refused an Owner tool because approval was withdrawn; the profile may be older.
  if (NOT_APPROVED.has(access.session.refusedCode ?? '')) return 'locked';
  const { data, isError, isFetching } = access.profileQuery;
  // Another refusal of an approved Owner is explained, and retried, by the Owner screens.
  if (data) return data.account.owner_application_status === 'approved' ? 'approved' : 'locked';
  // After a refusal the profile is not read again until the owner retries.
  if (access.refused) return access.session.accessCheckPending ? 'loading' : 'error';
  return isError && !isFetching ? 'error' : 'loading';
}
