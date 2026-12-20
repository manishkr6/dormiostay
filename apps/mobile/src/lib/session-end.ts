/**
 * Tells private in-memory state that a signed-in session has ended, whichever screens are mounted.
 *
 * `AuthProvider` reports it wherever it drops the query cache: at sign-out, on expiry, and when
 * another session replaces this one. A temporary session check is not an end.
 */
const listeners = new Set<() => void>();

export function onSessionEnd(listener: () => void): void {
  listeners.add(listener);
}

export function endSession(): void {
  listeners.forEach((listener) => listener());
}
