import type { LocalityChoice } from '../hooks/use-locality-detection';
import { onSessionEnd } from './session-end';

/** What an Owner has typed into the host application and not saved yet. */
export interface HostApplicationEntries {
  legalName?: string | undefined;
  businessName?: string | undefined;
  contactPhone?: string | undefined;
  propertyAddress?: string | undefined;
  locality?: LocalityChoice | undefined;
  notes?: string | undefined;
}

export function hasEntries(entries: HostApplicationEntries): boolean {
  const { legalName, businessName, contactPhone, propertyAddress, locality, notes } = entries;
  return [legalName, businessName, contactPhone, propertyAddress, locality, notes].some(
    (value) => value !== undefined,
  );
}

/**
 * Kept in memory only, for one user, so that a session check that cannot reach the server does not
 * lose the form with the screen. It is never written to the device, and closing the app erases it.
 */
let kept: { userId: string; entries: HostApplicationEntries } | null = null;

export function keepHostApplicationEntries(userId: string, entries: HostApplicationEntries): void {
  kept = hasEntries(entries) ? { userId, entries } : null;
}

/** Another user's entries are erased, not only withheld. */
export function keptHostApplicationEntries(userId: string): HostApplicationEntries {
  if (kept && kept.userId !== userId) kept = null;
  return kept?.entries ?? {};
}

onSessionEnd((end) => {
  if (!end.interrupted && end.nextUserId !== kept?.userId) kept = null;
});
