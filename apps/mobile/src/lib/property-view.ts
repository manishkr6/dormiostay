// T-27M native view counting. Best effort and memory-only: the server-signed visitor value and
// the first-contact nonce live in this module's memory for the app process and are never
// persisted (no SecureStore, AsyncStorage, files, logs or telemetry).
//
// Owner-approved native visitor session: "A native visitor session ends when the app process
// discards the in-memory view identity or 24 hours after it was issued, whichever comes first.
// A view counts at most once per listing per visitor session." The server enforces the 24-hour
// bound and deduplication; this client only has to avoid creating duplicate sessions:
// - one in-flight request establishes the identity (single flight); other screens wait for it;
// - while no identity is known, every request carries the same random nonce, so the server's
//   60-second first-contact adoption gives concurrent, retried and lost requests one identity;
// - writes are never retried automatically; a request with an uncertain outcome (network loss,
//   timeout, server error) is remembered, and if the nonce must be replaced after the adoption
//   window, those listings are skipped for the rest of the process rather than risking a second
//   count under a new identity (an undercount is preferred to a duplicate).
import { uuid } from 'expo-modules-core';
import { isValidPropertySlug } from '../../../property-detail';
import { ApiError } from './api-client';
import { apiClient } from './client';

export const NATIVE_VISITOR_HEADER = 'X-Property-View-Visitor';
export const NATIVE_NONCE_HEADER = 'X-Property-View-Nonce';
/** Server first-contact window is 60 s from the first adoption; stop reusing a nonce well before. */
export const NONCE_REUSE_WINDOW_MS = 45_000;
const VIEW_TIMEOUT_MS = 15_000;
const VISITOR_RE = /^v3\.[0-9]{10}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/;
const NONCE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type Attempt = 'adopt' | 'presented';

interface ViewState {
  identity: string | null;
  nonce: string | null;
  nonceFirstUsedAt: number | null;
  /** Listings whose request outcome is unknown, and whether it carried an identity. */
  uncertain: Map<string, Attempt>;
  /** Listings skipped for this process because a second count could not be ruled out. */
  skipped: Set<string>;
  establishing: Promise<void> | null;
}

let state: ViewState = freshState();
let now = () => Date.now();

function freshState(): ViewState {
  return {
    identity: null,
    nonce: null,
    nonceFirstUsedAt: null,
    uncertain: new Map(),
    skipped: new Set(),
    establishing: null,
  };
}

/** A cryptographically random UUIDv4 from the native module (SecureRandom / Foundation). */
function newNonce(): string | null {
  try {
    const value = uuid.v4().toLowerCase();
    return NONCE_RE.test(value) ? value : null;
  } catch {
    return null;
  }
}

function rotateNonce(): void {
  // Outcomes still unknown under the old nonce can no longer be tied to the next identity.
  for (const slug of state.uncertain.keys()) state.skipped.add(slug);
  state.uncertain.clear();
  state.nonce = newNonce();
  state.nonceFirstUsedAt = null;
}

type Outcome = 'sent' | 'not-counted' | 'uncertain';

function classify(error: unknown): Outcome {
  // Every 4xx (CSRF/transport rejection, invalid session, rate limit) happens before counting.
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return 'not-counted';
  return 'uncertain';
}

async function send(slug: string, bearer: string | null): Promise<void> {
  if (state.nonce === null) rotateNonce();
  if (
    state.identity === null &&
    state.nonceFirstUsedAt !== null &&
    now() - state.nonceFirstUsedAt > NONCE_REUSE_WINDOW_MS
  ) {
    rotateNonce();
  }
  if (state.skipped.has(slug)) return;
  const nonce = state.nonce;
  if (nonce === null) return; // no secure randomness: never count without first-contact safety
  const presented = state.identity;
  if (state.nonceFirstUsedAt === null) state.nonceFirstUsedAt = now();

  let issued: string | null = null;
  let outcome: Outcome;
  try {
    await apiClient<void>(`/properties/${slug}/views`, {
      method: 'POST',
      body: {},
      headers: {
        'X-Client-Type': 'native',
        [NATIVE_NONCE_HEADER]: nonce,
        ...(presented ? { [NATIVE_VISITOR_HEADER]: presented } : {}),
      },
      ...(bearer ? { bearer } : { skipAuth: true }),
      timeoutMs: VIEW_TIMEOUT_MS,
      onResponseHeaders: (headers) => {
        const value = headers.get(NATIVE_VISITOR_HEADER);
        issued = value !== null && VISITOR_RE.test(value) ? value : null;
      },
    });
    outcome = 'sent';
  } catch (error) {
    outcome = classify(error);
  }

  if (outcome === 'uncertain') {
    state.uncertain.set(slug, presented ? 'presented' : 'adopt');
    return;
  }
  // A rejection, or a success that issues no identity (the presented one was kept, or first
  // contact was not established), settles only this request. It never resolves an earlier
  // ambiguous attempt for the listing, which may already have counted: that record stays until
  // an issued identity proves the shared first contact, or the nonce is replaced and the listing
  // is skipped.
  if (outcome === 'not-counted') return;
  if (issued !== null && issued !== state.identity) {
    // A newly established identity (first contact, or the previous one expired). Uncertain
    // attempts adopted under this nonce share it; attempts that presented an older identity
    // may have counted under that one, so they are skipped.
    for (const [uncertainSlug, attempt] of state.uncertain) {
      if (attempt === 'presented') state.skipped.add(uncertainSlug);
    }
    state.uncertain.clear();
    state.identity = issued;
    // A later expiry starts a new first contact with a new nonce.
    state.nonce = newNonce();
    state.nonceFirstUsedAt = null;
  }
}

/**
 * Records one best-effort view of a public listing. Never throws, never retries and never
 * blocks the screen. `bearer` is the signed-in user's session (Owner/Admin exclusion), or null.
 * Never call it for previews or for details that are not freshly and publicly visible.
 */
export async function recordNativePropertyView(slug: string, bearer: string | null): Promise<void> {
  if (!isValidPropertySlug(slug)) return;
  try {
    // Single flight: while no identity is known, one request at a time establishes it.
    while (state.identity === null && state.establishing) {
      await state.establishing.catch(() => undefined);
    }
    if (state.identity === null) {
      const current = send(slug, bearer);
      state.establishing = current;
      try {
        await current;
      } finally {
        if (state.establishing === current) state.establishing = null;
      }
      return;
    }
    await send(slug, bearer);
  } catch {
    // Intentionally ignored: view counting never affects browsing.
  }
}

/** Test-only: inspect and reset the in-memory state and clock. */
export const __propertyViewTesting = {
  reset(clock?: () => number) {
    state = freshState();
    now = clock ?? (() => Date.now());
  },
  snapshot() {
    return {
      identity: state.identity,
      nonce: state.nonce,
      uncertain: new Map(state.uncertain),
      skipped: new Set(state.skipped),
    };
  },
};
