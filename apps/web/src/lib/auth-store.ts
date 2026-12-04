import { createContext, useContext } from 'react';
import type { ProfileResponse, UserResponse } from './auth-api';

export type AuthStatus = 'loading' | 'authenticated' | 'guest' | 'expired' | 'error';

export interface AuthContextValue {
  status: AuthStatus;
  user: UserResponse | null;
  profile: ProfileResponse | null;
  adminMfaVerified: boolean;
  sessionExpired: boolean;
  authDisabled: boolean;
  errorMessage: string | null;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  clearExpiredNotice: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
