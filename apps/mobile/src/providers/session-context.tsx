import { useOptionalAuth } from './auth-context';
import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const WELCOME_SEEN_STORAGE_KEY = 'dormiostay_welcome_seen';

async function getStoredWelcomeSeen(): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(WELCOME_SEEN_STORAGE_KEY) === 'true';
      }
      return false;
    }
    const isAvail = await SecureStore.isAvailableAsync().catch(() => false);
    if (!isAvail) return false;
    const val = await SecureStore.getItemAsync(WELCOME_SEEN_STORAGE_KEY);
    return val === 'true';
  } catch {
    return false;
  }
}

async function setStoredWelcomeSeen(seen: boolean): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, seen ? 'true' : 'false');
      }
      return;
    }
    const isAvail = await SecureStore.isAvailableAsync().catch(() => false);
    if (!isAvail) return;
    await SecureStore.setItemAsync(WELCOME_SEEN_STORAGE_KEY, seen ? 'true' : 'false');
  } catch {
    // Graceful in-memory fallback
  }
}

export interface SessionUser {
  name: string;
  email: string;
  college?: string;
}

export interface SessionContextValue {
  isGuest: boolean;
  isAuthenticated: boolean;
  user: SessionUser | null;
  intendedDestination: string | null;
  setIntendedDestination: (path: string | null) => void;
  logout: () => void;
  hasSeenWelcome: boolean;
  /** The stored choice and the stored session are both known, so Welcome can be decided. */
  isWelcomeReady: boolean;
  setHasSeenWelcome: (seen: boolean) => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) {
    // Provide a safe fallback if used outside provider
    return {
      isGuest: true,
      isAuthenticated: false,
      user: null,
      intendedDestination: null,
      setIntendedDestination: () => {},
      logout: () => {},
      hasSeenWelcome: true,
      isWelcomeReady: true,
      setHasSeenWelcome: async () => {},
    };
  }
  return context;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  const identity = auth?.status === 'authenticated' ? auth.user : null;
  const user = identity
    ? { name: auth?.profile?.full_name ?? identity.email, email: identity.email }
    : null;
  const logout = () => {
    void auth?.logout();
  };
  const [previousIdentity, setPreviousIdentity] = useState(identity?.id);
  const [intendedDestination, setIntendedDestination] = useState<string | null>(null);
  // Welcome is for the first launch only. Leaving it, or signing in, is remembered on the device,
  // so returning guests and people who sign out go straight to Explore.
  const [hasSeenWelcome, setHasSeenWelcomeState] = useState<boolean>(false);
  const [isWelcomeLoaded, setIsWelcomeLoaded] = useState<boolean>(false);
  // Becomes true once the stored session has been checked for the first time after a launch.
  const [isSessionChecked, setIsSessionChecked] = useState(auth?.status !== 'loading');
  if (!isSessionChecked && auth?.status !== 'loading') setIsSessionChecked(true);

  if (previousIdentity !== identity?.id) {
    setPreviousIdentity(identity?.id);
    setIntendedDestination(null);
  }
  if (identity && !hasSeenWelcome) setHasSeenWelcomeState(true);

  useEffect(() => {
    // Never rejects. A stored `false` must not undo a dismissal made while it was being read.
    void getStoredWelcomeSeen().then((seen) => {
      if (seen) setHasSeenWelcomeState(true);
      setIsWelcomeLoaded(true);
    });
  }, []);

  const identityId = identity?.id;
  useEffect(() => {
    if (identityId) void setStoredWelcomeSeen(true);
  }, [identityId]);

  const isAuthenticated = user !== null;
  const isGuest = !isAuthenticated;

  const setHasSeenWelcome = async (seen: boolean) => {
    setHasSeenWelcomeState(seen);
    await setStoredWelcomeSeen(seen);
  };

  return (
    <SessionContext.Provider
      value={{
        isGuest,
        isAuthenticated,
        user,
        intendedDestination,
        setIntendedDestination,
        logout,
        hasSeenWelcome,
        isWelcomeReady: isWelcomeLoaded && isSessionChecked,
        setHasSeenWelcome,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}
