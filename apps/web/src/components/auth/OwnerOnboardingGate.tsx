import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { OwnerLockedShell } from '../../layouts/OwnerLockedShell';
import {
  isLockExempt,
  isOwnerApplicationPath,
  OWNER_APPLICATION_PATH,
  useOwnerLock,
} from '../../lib/owner-lock';
import { ErrorState } from '../ui/error-state';

/**
 * Holds an owner on the host application until it is approved, on every route of the app. It
 * waits for the answer, so an approved owner never sees the form flash, and it fails closed.
 */
export function OwnerOnboardingGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { state, retry } = useOwnerLock();

  if (state === 'open' || isLockExempt(pathname)) return children;
  if (state === 'checking')
    return (
      <div
        role="status"
        className="min-h-screen bg-canvas flex items-center justify-center px-4 text-sm text-muted"
      >
        Checking your host approval…
      </div>
    );
  if (state === 'error')
    return (
      <OwnerLockedShell>
        <ErrorState
          title="We couldn’t check your host approval"
          description="Check your connection and try again."
          onRetry={retry}
        />
      </OwnerLockedShell>
    );
  if (isOwnerApplicationPath(pathname)) return children;
  return <Navigate to={OWNER_APPLICATION_PATH} replace />;
}
