// T-27M native view counting: memory-only identity, stable first-contact nonce, single flight,
// no automatic retries, and skipping (never duplicating) when an outcome stays uncertain.
let mockUuidCounter = 0;
let mockUuidFails = false;
jest.mock('expo-modules-core', () => ({
  ...jest.requireActual('expo-modules-core'),
  uuid: {
    v4: () => {
      if (mockUuidFails) throw new Error('no native module');
      mockUuidCounter += 1;
      return `00000000-0000-4000-8000-${String(mockUuidCounter).padStart(12, '0')}`;
    },
  },
}));
const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

import { ApiError } from '../lib/api-client';
import {
  NATIVE_NONCE_HEADER,
  NATIVE_VISITOR_HEADER,
  NONCE_REUSE_WINDOW_MS,
  __propertyViewTesting,
  recordNativePropertyView,
} from '../lib/property-view';

const VISITOR_A = `v3.1765843200.${'a'.repeat(43)}.${'b'.repeat(43)}`;
const VISITOR_B = `v3.1765929600.${'c'.repeat(43)}.${'d'.repeat(43)}`;

type Options = {
  method: string;
  headers: Record<string, string>;
  skipAuth?: boolean;
  bearer?: string;
  body?: unknown;
  onResponseHeaders?: (headers: Headers) => void;
};

let clock = 1_000_000;
const calls = () => mockApiClient.mock.calls as [string, Options][];
const sentNonce = (i: number) => calls()[i]?.[1].headers[NATIVE_NONCE_HEADER];
const sentVisitor = (i: number) => calls()[i]?.[1].headers[NATIVE_VISITOR_HEADER];

/** A 204 that issues `visitor` (or nothing). */
const issue = (visitor: string | null) => async (_path: string, options: Options) => {
  options.onResponseHeaders?.(new Headers(visitor ? { [NATIVE_VISITOR_HEADER]: visitor } : {}));
  return undefined;
};
const networkFailure = async () => {
  throw new ApiError('NETWORK_ERROR', 'offline', 0);
};

beforeEach(() => {
  mockApiClient.mockReset();
  mockUuidCounter = 0;
  mockUuidFails = false;
  clock = 1_000_000;
  __propertyViewTesting.reset(() => clock);
});

describe('native property view counting', () => {
  it('establishes a memory-only identity on first contact and presents it afterwards', async () => {
    mockApiClient.mockImplementationOnce(issue(VISITOR_A)).mockImplementation(issue(null));
    await recordNativePropertyView('stay-one', null);
    await recordNativePropertyView('stay-two', null);

    expect(calls()[0]?.[0]).toBe('/properties/stay-one/views');
    expect(calls()[0]?.[1]).toMatchObject({
      method: 'POST',
      body: {},
      skipAuth: true,
      headers: { 'X-Client-Type': 'native' },
    });
    expect(sentNonce(0)).toMatch(/^[0-9a-f-]{36}$/);
    expect(sentVisitor(0)).toBeUndefined();
    expect(sentVisitor(1)).toBe(VISITOR_A);
    // A fresh nonce follows an established identity, for a later expiry's first contact.
    expect(sentNonce(1)).not.toBe(sentNonce(0));
    expect(__propertyViewTesting.snapshot().identity).toBe(VISITOR_A);
  });

  it('sends the signed-in Bearer instead of skipping auth, for Owner exclusion', async () => {
    mockApiClient.mockImplementation(issue(VISITOR_A));
    await recordNativePropertyView('stay-one', 'session-token');
    expect(calls()[0]?.[1].bearer).toBe('session-token');
    expect(calls()[0]?.[1].skipAuth).toBeUndefined();
  });

  it('is single flight while no identity exists: concurrent screens share one first contact', async () => {
    let release!: () => void;
    mockApiClient
      .mockImplementationOnce(
        (path: string, options: Options) =>
          new Promise<undefined>((resolve) => {
            release = () => {
              options.onResponseHeaders?.(new Headers({ [NATIVE_VISITOR_HEADER]: VISITOR_A }));
              resolve(undefined);
            };
          }),
      )
      .mockImplementation(issue(null));
    const first = recordNativePropertyView('stay-one', null);
    const second = recordNativePropertyView('stay-two', null);
    await Promise.resolve();
    await Promise.resolve();
    expect(mockApiClient).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    expect(mockApiClient).toHaveBeenCalledTimes(2);
    expect(sentVisitor(1)).toBe(VISITOR_A);
  });

  it('keeps the same nonce after an uncertain failure within the adoption window', async () => {
    mockApiClient
      .mockImplementationOnce(networkFailure)
      .mockImplementationOnce(issue(VISITOR_A))
      .mockImplementation(issue(null));
    await recordNativePropertyView('stay-one', null);
    expect(mockApiClient).toHaveBeenCalledTimes(1); // no automatic retry
    clock += NONCE_REUSE_WINDOW_MS - 1;
    await recordNativePropertyView('stay-two', null);
    expect(sentNonce(1)).toBe(sentNonce(0));
    // The lost first request was adopted under the same nonce, so it shares this identity:
    // revisiting it later presents the identity and the server deduplicates.
    await recordNativePropertyView('stay-one', null);
    expect(mockApiClient).toHaveBeenCalledTimes(3);
    expect(sentVisitor(2)).toBe(VISITOR_A);
  });

  it('skips a listing whose outcome stays uncertain once the nonce must be replaced', async () => {
    mockApiClient
      .mockImplementationOnce(networkFailure)
      .mockImplementationOnce(issue(VISITOR_A))
      .mockImplementation(issue(null));
    await recordNativePropertyView('stay-one', null);
    clock += NONCE_REUSE_WINDOW_MS + 1;
    await recordNativePropertyView('stay-two', null);
    expect(sentNonce(1)).not.toBe(sentNonce(0));
    expect(__propertyViewTesting.snapshot().skipped.has('stay-one')).toBe(true);
    await recordNativePropertyView('stay-one', null);
    expect(mockApiClient).toHaveBeenCalledTimes(2); // undercount rather than a duplicate
  });

  it('skips uncertain listings that presented an older identity when a new one is issued', async () => {
    mockApiClient
      .mockImplementationOnce(issue(VISITOR_A))
      .mockImplementationOnce(networkFailure)
      .mockImplementationOnce(issue(VISITOR_B))
      .mockImplementation(issue(null));
    await recordNativePropertyView('stay-one', null);
    await recordNativePropertyView('stay-two', null); // presented A, outcome unknown
    await recordNativePropertyView('stay-three', null); // A expired: B issued
    expect(__propertyViewTesting.snapshot().identity).toBe(VISITOR_B);
    expect(__propertyViewTesting.snapshot().skipped.has('stay-two')).toBe(true);
    await recordNativePropertyView('stay-two', null);
    expect(mockApiClient).toHaveBeenCalledTimes(3);
  });

  it('treats a 4xx as not counted and server errors as uncertain, never retrying either', async () => {
    mockApiClient
      .mockRejectedValueOnce(new ApiError('RATE_LIMITED', 'slow down', 429))
      .mockRejectedValueOnce(new ApiError('INTERNAL', 'boom', 500));
    await recordNativePropertyView('stay-one', null);
    await recordNativePropertyView('stay-two', null);
    const snapshot = __propertyViewTesting.snapshot();
    expect(snapshot.uncertain.has('stay-one')).toBe(false);
    expect(snapshot.uncertain.get('stay-two')).toBe('adopt');
    expect(mockApiClient).toHaveBeenCalledTimes(2);
  });

  it('ignores a malformed issued value and never throws', async () => {
    mockApiClient.mockImplementationOnce(issue('v3.not-valid')).mockImplementation(async () => {
      throw new Error('unexpected');
    });
    await expect(recordNativePropertyView('stay-one', null)).resolves.toBeUndefined();
    expect(__propertyViewTesting.snapshot().identity).toBeNull();
    await expect(recordNativePropertyView('stay-two', null)).resolves.toBeUndefined();
  });

  it('never sends without secure randomness or for an invalid slug', async () => {
    await recordNativePropertyView('../admin', null);
    await recordNativePropertyView('Stay-Upper', null);
    mockUuidFails = true;
    await recordNativePropertyView('stay-one', null);
    expect(mockApiClient).not.toHaveBeenCalled();
  });

  it('forgets everything when the process discards the in-memory identity', async () => {
    mockApiClient.mockImplementation(issue(VISITOR_A));
    await recordNativePropertyView('stay-one', null);
    __propertyViewTesting.reset(() => clock);
    mockApiClient.mockClear();
    await recordNativePropertyView('stay-one', null);
    expect(sentVisitor(0)).toBeUndefined();
  });
});

/**
 * A deterministic model of the T-27 server for the uncertainty regressions: 60-second
 * first-contact adoption keyed by the nonce, at most one count per (identity, listing), and a
 * 204 that returns the visitor value only for a newly adopted first contact. `lost` commits the
 * count and then loses the response; rejections happen before any counting; `no-identity` is a
 * 204 whose first-contact adoption failed (nothing counted, no visitor value returned).
 */
type Step = 'ok' | 'lost' | '429' | '401' | 'no-identity';
const FIRST_CONTACT_MS = 60_000;

function createServer() {
  const plans = new Map<string, Step[]>();
  const firstContact = new Map<string, { identity: string; adoptedAt: number }>();
  const valid = new Set<string>();
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  let issuedCount = 0;

  const handle = async (path: string, options: Options) => {
    const slug = /^\/properties\/([^/]+)\/views$/.exec(path)?.[1] ?? '';
    const step = plans.get(slug)?.shift() ?? 'ok';
    if (step === '429') throw new ApiError('RATE_LIMITED', 'slow down', 429);
    if (step === '401') throw new ApiError('UNAUTHENTICATED', 'expired session', 401);
    if (step === 'no-identity') {
      options.onResponseHeaders?.(new Headers({}));
      return undefined;
    }
    const presented = options.headers[NATIVE_VISITOR_HEADER];
    let identity: string;
    let issued: string | null = null;
    if (presented && valid.has(presented)) {
      identity = presented;
    } else {
      const nonce = options.headers[NATIVE_NONCE_HEADER] ?? '';
      const held = firstContact.get(nonce);
      if (held && clock - held.adoptedAt < FIRST_CONTACT_MS) {
        identity = held.identity;
      } else {
        issuedCount += 1;
        const n = String(issuedCount);
        identity = `v3.${1765843200 + issuedCount}.${n.padStart(43, 'x')}.${n.padStart(43, 'y')}`;
        firstContact.set(nonce, { identity, adoptedAt: clock });
        valid.add(identity);
      }
      issued = identity;
    }
    if (!seen.has(`${identity}|${slug}`)) {
      seen.add(`${identity}|${slug}`);
      counts.set(slug, (counts.get(slug) ?? 0) + 1);
    }
    if (step === 'lost') throw new ApiError('NETWORK_ERROR', 'response lost', 0);
    options.onResponseHeaders?.(new Headers(issued ? { [NATIVE_VISITOR_HEADER]: issued } : {}));
    return undefined;
  };

  return {
    install() {
      mockApiClient.mockImplementation(handle);
    },
    plan(slug: string, ...steps: Step[]) {
      plans.set(slug, [...(plans.get(slug) ?? []), ...steps]);
    },
    count: (slug: string) => counts.get(slug) ?? 0,
    expire(identity: string) {
      valid.delete(identity);
    },
  };
}

const requestsFor = (slug: string) =>
  calls().filter(([path]) => path === `/properties/${slug}/views`).length;
const nonceOf = (slug: string, nth: number) =>
  calls().filter(([path]) => path === `/properties/${slug}/views`)[nth]?.[1].headers[
    NATIVE_NONCE_HEADER
  ];

describe('native view counting: an ambiguous outcome survives later definitive answers', () => {
  it.each([
    ['429 rate limit', '429' as const, null],
    ['401 rejected session', '401' as const, 'expired-session'],
    ['success without a visitor identity', 'no-identity' as const, null],
  ])(
    'lost response -> %s -> adoption window expires -> revisit is skipped, never counted twice',
    async (_label, later, laterBearer) => {
      const server = createServer();
      server.install();
      server.plan('stay-one', 'lost', later);

      await recordNativePropertyView('stay-one', null); // counted, response lost
      clock += 1_000;
      await recordNativePropertyView('stay-one', laterBearer); // definitive, but only for itself
      expect(nonceOf('stay-one', 1)).toBe(nonceOf('stay-one', 0)); // same first contact
      const stillUncertain = __propertyViewTesting.snapshot().uncertain.get('stay-one');

      clock += FIRST_CONTACT_MS + 1;
      await recordNativePropertyView('stay-one', null);

      expect(server.count('stay-one')).toBe(1);
      expect(requestsFor('stay-one')).toBe(2); // no third request under a replacement nonce
      expect(__propertyViewTesting.snapshot().skipped.has('stay-one')).toBe(true);
      expect(stillUncertain).toBe('adopt');

      // Another listing still establishes a new identity under a replacement nonce.
      await recordNativePropertyView('stay-two', null);
      expect(nonceOf('stay-two', 0)).not.toBe(nonceOf('stay-one', 0));
      expect(server.count('stay-two')).toBe(1);
      expect(__propertyViewTesting.snapshot().identity).not.toBeNull();
      await recordNativePropertyView('stay-one', null);
      expect(requestsFor('stay-one')).toBe(2);
      expect(server.count('stay-one')).toBe(1);
    },
  );

  it('keeps the uncertainty across repeated definitive rejections', async () => {
    const server = createServer();
    server.install();
    server.plan('stay-one', 'lost', '429', '401', 'no-identity', '429');

    await recordNativePropertyView('stay-one', null);
    for (let i = 0; i < 4; i += 1) {
      clock += 5_000;
      await recordNativePropertyView('stay-one', i === 1 ? 'expired-session' : null);
    }
    const nonces = new Set(calls().map(([, options]) => options.headers[NATIVE_NONCE_HEADER]));
    expect(nonces.size).toBe(1);
    const stillUncertain = __propertyViewTesting.snapshot().uncertain.get('stay-one');

    clock += FIRST_CONTACT_MS + 1;
    await recordNativePropertyView('stay-one', null);
    await recordNativePropertyView('stay-one', null);
    expect(server.count('stay-one')).toBe(1);
    expect(requestsFor('stay-one')).toBe(5);
    expect(__propertyViewTesting.snapshot().skipped.has('stay-one')).toBe(true);
    expect(stillUncertain).toBe('adopt');
  });

  it('recovers normally from a definitive rejection when nothing earlier was ambiguous', async () => {
    const server = createServer();
    server.install();
    server.plan('stay-one', '429');
    server.plan('stay-two', '401');
    server.plan('stay-three', 'no-identity');

    await recordNativePropertyView('stay-one', null);
    await recordNativePropertyView('stay-two', 'expired-session');
    await recordNativePropertyView('stay-three', null);
    expect(__propertyViewTesting.snapshot().uncertain.size).toBe(0);
    expect(server.count('stay-one') + server.count('stay-two') + server.count('stay-three')).toBe(
      0,
    );

    clock += FIRST_CONTACT_MS + 1;
    await recordNativePropertyView('stay-one', null);
    await recordNativePropertyView('stay-two', null);
    await recordNativePropertyView('stay-three', null);
    expect(requestsFor('stay-one')).toBe(2);
    expect(requestsFor('stay-two')).toBe(2);
    expect(requestsFor('stay-three')).toBe(2);
    expect(nonceOf('stay-one', 1)).not.toBe(nonceOf('stay-one', 0)); // window passed
    const snapshot = __propertyViewTesting.snapshot();
    expect(snapshot.skipped.size).toBe(0);
    expect(snapshot.identity).not.toBeNull();
    expect(server.count('stay-one')).toBe(1);
    expect(server.count('stay-two')).toBe(1);
    expect(server.count('stay-three')).toBe(1);
  });

  it('counts normally under an established identity and lets the server deduplicate revisits', async () => {
    const server = createServer();
    server.install();
    await recordNativePropertyView('stay-one', null);
    const identity = __propertyViewTesting.snapshot().identity;
    expect(identity).not.toBeNull();
    await recordNativePropertyView('stay-two', null);
    clock += FIRST_CONTACT_MS * 10;
    await recordNativePropertyView('stay-one', null);
    expect(sentVisitor(1)).toBe(identity);
    expect(sentVisitor(2)).toBe(identity);
    expect(mockApiClient).toHaveBeenCalledTimes(3);
    expect(server.count('stay-one')).toBe(1);
    expect(server.count('stay-two')).toBe(1);
    const snapshot = __propertyViewTesting.snapshot();
    expect(snapshot.skipped.size).toBe(0);
    expect(snapshot.uncertain.size).toBe(0);
  });

  it('keeps a presented-identity ambiguity through a later rejection and skips it when the identity is replaced', async () => {
    const server = createServer();
    server.install();
    server.plan('stay-two', 'lost', '429');
    await recordNativePropertyView('stay-one', null);
    const first = __propertyViewTesting.snapshot().identity as string;
    await recordNativePropertyView('stay-two', null); // presented, counted, response lost
    await recordNativePropertyView('stay-two', null); // 429 for itself only
    const stillUncertain = __propertyViewTesting.snapshot().uncertain.get('stay-two');

    // The server stops accepting the first identity and issues another. The existing conservative
    // rule skips listings whose attempt under the old identity is unresolved; a later rejection
    // must not exempt a listing from it.
    server.expire(first);
    clock += FIRST_CONTACT_MS + 1;
    await recordNativePropertyView('stay-three', null);
    expect(__propertyViewTesting.snapshot().identity).not.toBe(first);
    await recordNativePropertyView('stay-two', null);
    expect(server.count('stay-two')).toBe(1);
    expect(requestsFor('stay-two')).toBe(2);
    expect(__propertyViewTesting.snapshot().skipped.has('stay-two')).toBe(true);
    expect(stillUncertain).toBe('presented');
  });

  it('keeps per-listing uncertainty correct when requests for several listings run concurrently', async () => {
    const server = createServer();
    server.install();
    server.plan('stay-one', 'lost', '429');
    server.plan('stay-two', 'no-identity');
    server.plan('stay-three', '429');

    await recordNativePropertyView('stay-one', null); // counted, response lost
    clock += 1_000;
    await Promise.all([
      recordNativePropertyView('stay-one', null),
      recordNativePropertyView('stay-two', null),
      recordNativePropertyView('stay-three', null),
    ]);
    expect(mockApiClient).toHaveBeenCalledTimes(4);
    expect(new Set(calls().map(([, options]) => options.headers[NATIVE_NONCE_HEADER])).size).toBe(
      1,
    );
    const stillUncertain = [...__propertyViewTesting.snapshot().uncertain.keys()];

    clock += FIRST_CONTACT_MS + 1;
    await Promise.all([
      recordNativePropertyView('stay-one', null),
      recordNativePropertyView('stay-two', null),
      recordNativePropertyView('stay-three', null),
    ]);
    expect(server.count('stay-one')).toBe(1);
    expect(server.count('stay-two')).toBe(1);
    expect(server.count('stay-three')).toBe(1);
    expect(requestsFor('stay-one')).toBe(2);
    expect(requestsFor('stay-two')).toBe(2);
    expect(requestsFor('stay-three')).toBe(2);
    expect(nonceOf('stay-two', 1)).not.toBe(nonceOf('stay-one', 0));
    expect([...__propertyViewTesting.snapshot().skipped]).toEqual(['stay-one']);
    expect(stillUncertain).toEqual(['stay-one']);
  });

  it('still resolves an ambiguity that a later success proves shares the same first contact', async () => {
    const server = createServer();
    server.install();
    server.plan('stay-one', 'lost', '429');
    await recordNativePropertyView('stay-one', null); // adopted identity X, response lost
    await recordNativePropertyView('stay-one', null); // 429
    await Promise.all([
      recordNativePropertyView('stay-two', null), // same nonce: X is issued
      recordNativePropertyView('stay-three', null),
    ]);
    const snapshot = __propertyViewTesting.snapshot();
    expect(snapshot.identity).not.toBeNull();
    expect(snapshot.uncertain.size).toBe(0);
    expect(snapshot.skipped.size).toBe(0);
    clock += FIRST_CONTACT_MS + 1;
    await recordNativePropertyView('stay-one', null);
    expect(requestsFor('stay-one')).toBe(3);
    expect(calls().at(-1)?.[1].headers[NATIVE_VISITOR_HEADER]).toBe(snapshot.identity);
    expect(server.count('stay-one')).toBe(1); // the server deduplicates under the shared identity
  });
});
