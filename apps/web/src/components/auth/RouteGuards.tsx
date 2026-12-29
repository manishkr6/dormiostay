import { Fragment, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../../lib/auth-store';
import { getSafeReturnTo, roleHomePath, type UserRole } from '../../lib/auth-api';

export interface RequireAuthProps {
  children: ReactNode;
  allowedRoles?: UserRole[];
  requireVerified?: boolean;
  requireAdminMfa?: boolean;
}

export function RequireAuth({
  children,
  allowedRoles,
  requireVerified = false,
  requireAdminMfa = false,
}: RequireAuthProps) {
  const { status, user, adminMfaVerified, sessionExpired } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-[240px] items-center justify-center p-8 text-sm font-medium text-muted"
      >
        Verifying your session…
      </div>
    );
  }

  if (status !== 'authenticated' || !user) {
    const from = getSafeReturnTo(`${location.pathname}${location.search}`, '/');
    const target = requireAdminMfa ? '/admin/mfa' : '/login';
    return (
      <Navigate
        to={target}
        state={{ from, sessionExpired: sessionExpired || status === 'expired' }}
        replace
      />
    );
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={roleHomePath(user.role, adminMfaVerified)} replace />;
  }

  if (requireAdminMfa && (user.role !== 'admin' || !adminMfaVerified)) {
    return <Navigate to="/admin/mfa" replace />;
  }

  if (requireVerified && !user.email_verified) {
    return <Navigate to="/verify-email" state={{ email: user.email }} replace />;
  }

  // A re-check keeps the page mounted, so another account must start with a new one.
  return <Fragment key={user.id}>{children}</Fragment>;
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const { status, user, adminMfaVerified } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-[240px] items-center justify-center p-8 text-sm font-medium text-muted"
      >
        Loading…
      </div>
    );
  }

  if (status === 'authenticated' && user) {
    const stateFrom =
      typeof (location.state as { from?: unknown } | null)?.from === 'string'
        ? (location.state as { from: string }).from
        : null;
    const dest = getSafeReturnTo(stateFrom, roleHomePath(user.role, adminMfaVerified));
    return <Navigate to={dest} replace />;
  }

  return <>{children}</>;
}
