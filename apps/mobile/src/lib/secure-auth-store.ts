import { File, Paths } from 'expo-file-system';
import { configuredApiBase } from './config';
import { createSessionStore, sessionStorageKey } from './session-store';

function apiBase() {
  const base = configuredApiBase();
  if (!base) throw new SecureStorageError('The API connection is not configured.');
  return base;
}
// Presence of this empty, purgeable file permits automatic restoration.
function restoreMarker() {
  return new File(Paths.cache, sessionStorageKey(apiBase()) + '.restore');
}

export class SecureStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecureStorageError';
  }
}

function isValidOpaqueToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

export const secureAuthStore = {
  async getSessionToken(): Promise<string | null> {
    if (!configuredApiBase()) return null;
    try {
      if (!restoreMarker().exists) return null;
      const value = await createSessionStore(apiBase()).get();
      if (!value || !isValidOpaqueToken(value)) {
        return null;
      }
      return value;
    } catch {
      throw new SecureStorageError(
        'Could not read your secure session. Unlock the device and try again.',
      );
    }
  },

  async setSessionToken(token: string): Promise<void> {
    if (!isValidOpaqueToken(token)) {
      throw new SecureStorageError('Received an invalid session credential format.');
    }
    try {
      const marker = restoreMarker();
      if (marker.exists) marker.delete();
      if (marker.exists) throw new SecureStorageError('Could not reset session restoration.');
      const store = createSessionStore(apiBase());
      await store.set(token);
      if ((await store.get()) !== token) throw new SecureStorageError('Session write failed.');
      marker.create();
      if (!marker.exists) throw new SecureStorageError('Session restoration is unavailable.');
    } catch {
      throw new SecureStorageError('Could not save your session securely on this device.');
    }
  },

  async clearSessionToken(): Promise<boolean> {
    try {
      const marker = restoreMarker();
      if (marker.exists) marker.delete();
    } catch {
      // Keychain deletion or overwriting can still invalidate the credential.
    }
    try {
      await createSessionStore(apiBase()).delete();
      // The pinned iOS module discards SecItemDelete's OSStatus.
      if ((await createSessionStore(apiBase()).get()) === null) return true;
    } catch {
      // A locked or failed delete may leave a readable credential.
    }
    try {
      const store = createSessionStore(apiBase());
      await store.set('signed-out');
      return (await store.get()) === 'signed-out';
    } catch {
      return false;
    }
  },
};
