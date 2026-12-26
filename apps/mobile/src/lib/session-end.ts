/**
 * Tells private in-memory state that a signed-in session has ended, whichever screens are mounted.
 *
 * `AuthProvider` reports it wherever it drops the query cache: at sign-out, on expiry, when a check
 * could not reach the server, and when another session replaces this one. A temporary session check
 * is not an end.
 */
export type SessionEnd =
  /** The check could not be completed. The same person may still turn out to be signed in. */
  | { interrupted: true }
  /** Who is signed in now, or `null` after a sign-out, an expiry or a revocation. */
  | { interrupted: false; nextUserId: string | null };

type Listener = (end: SessionEnd) => void;
const listeners = new Set<Listener>();

export function onSessionEnd(listener: Listener): void {
  listeners.add(listener);
}

export function endSession(end: SessionEnd): void {
  listeners.forEach((listener) => listener(end));
}
