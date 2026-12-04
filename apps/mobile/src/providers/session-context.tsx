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
  savedIds: Set<string>;
  toggleSave: (propertyId: string) => boolean;
  hasSeenWelcome: boolean;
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
      savedIds: new Set(),
      toggleSave: () => false,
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
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  // Temporary development policy: Welcome screen is shown on every fresh app launch.
  // During an active session, once dismissed via Explore, it remains dismissed.
  const [hasSeenWelcome, setHasSeenWelcomeState] = useState<boolean>(false);
  const [isWelcomeReady, setIsWelcomeReady] = useState<boolean>(true);

  if (previousIdentity !== identity?.id) {
    setPreviousIdentity(identity?.id);
    setSavedIds(new Set());
    setIntendedDestination(null);
  }

  useEffect(() => {
    // Warm up SecureStore silently for forward compatibility
    getStoredWelcomeSeen()
      .then(() => setIsWelcomeReady(true))
      .catch(() => setIsWelcomeReady(true));
  }, []);

  const isAuthenticated = user !== null;
  const isGuest = !isAuthenticated;

  const setHasSeenWelcome = async (seen: boolean) => {
    setHasSeenWelcomeState(seen);
    await setStoredWelcomeSeen(seen);
  };

  const toggleSave = (propertyId: string): boolean => {
    let nowSaved = false;
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(propertyId)) {
        next.delete(propertyId);
        nowSaved = false;
      } else {
        next.add(propertyId);
        nowSaved = true;
      }
      return next;
    });
    return nowSaved;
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
        savedIds,
        toggleSave,
        hasSeenWelcome,
        isWelcomeReady,
        setHasSeenWelcome,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}
