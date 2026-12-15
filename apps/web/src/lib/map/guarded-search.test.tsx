import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSearchParams, searchPublicProperties } from '../public-discovery-api';
import {
  GUARDED_SEARCH_KEY_ROOT,
  useGuardedPropertySearch,
  type SearchRequestDecision,
} from './guarded-search';
import type { MapBounds } from './map-bounds';

interface Pending {
  url: string;
  resolve: (status: number, body?: unknown) => void;
  aborted: () => boolean;
}

function controlledFetch(options: { ignoreAbort?: boolean } = {}) {
  const pending: Pending[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new Promise<Response>((resolve, reject) => {
      const signal = init?.signal;
      // `ignoreAbort` models a transport that still delivers a response after cancellation.
      if (!options.ignoreAbort) {
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }
      pending.push({
        url,
        aborted: () => Boolean(signal?.aborted),
        resolve: (status, body) =>
          resolve(
            new Response(JSON.stringify(body ?? { error: { code: 'NOT_FOUND', message: 'nf' } }), {
              status,
              headers: { 'Content-Type': 'application/json' },
            }),
          ),
      });
    });
  });
  return pending;
}

/** A complete, schema-valid public search card (backend `PublicPropertySearchItem`). */
function card(id: string) {
  return {
    id,
    name: id,
    slug: `stay-${id}`,
    category_id: 'cat-1',
    category_name: 'PG',
    gender_policy: null,
    verification_status: 'verified',
    published_at: null,
    updated_at: '2026-12-12T00:00:00Z',
    last_availability_update_at: null,
    starting_monthly_rent: null,
    matching_available_beds: 0,
    total_available_beds: 0,
    sharing_types: [],
    location: null,
    cover_image: null,
    amenities: [],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
  };
}

function page(ids: string[], total = ids.length, p = 1) {
  return {
    items: ids.map(card),
    total,
    page: p,
    page_size: 12,
  };
}

function eligible(p: number, extra: Record<string, unknown> = {}): SearchRequestDecision {
  return { status: 'eligible', params: normalizeSearchParams({ page: p, ...extra }), bounds: null };
}

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function setup(initial: SearchRequestDecision, client: QueryClient = newClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(({ decision }) => useGuardedPropertySearch(decision), {
    wrapper,
    initialProps: { decision: initial },
  });
}

const ids = (view: ReturnType<typeof useGuardedPropertySearch>) =>
  view.kind === 'ready' ? view.data.items.map((i) => i.id) : view.kind;

afterEach(() => vi.restoreAllMocks());

describe('useGuardedPropertySearch adversarial ordering', () => {
  it('issues nothing while ineligible', () => {
    const pending = controlledFetch();
    const { result } = setup({ status: 'pending-campus', catalogFailed: false });
    expect(result.current.kind).toBe('pending-campus');
    expect(pending).toHaveLength(0);
  });

  it('never lets a late older page response overwrite the newer page', async () => {
    const pending = controlledFetch();
    const { result, rerender } = setup(eligible(1));
    await waitFor(() => expect(pending).toHaveLength(1));
    rerender({ decision: eligible(2) });
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[0]!.aborted()).toBe(true);
    await act(async () => pending[1]!.resolve(200, page(['p2'], 24, 2)));
    await waitFor(() => expect(ids(result.current)).toEqual(['p2']));
    // The aborted page-1 request settling late has no effect.
    await act(async () => pending[0]!.resolve(200, page(['p1'], 24, 1)));
    expect(ids(result.current)).toEqual(['p2']);
  });

  it('keeps a 404 authoritative over cached results, cached revisits and failed retries', async () => {
    const pending = controlledFetch();
    const { result, rerender } = setup(eligible(1));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(200, page(['a'])));
    await waitFor(() => expect(ids(result.current)).toEqual(['a']));

    rerender({ decision: eligible(2) });
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(404));
    await waitFor(() => expect(result.current.kind).toBe('disabled'));

    // Back to the cached page 1: its old data must not reappear; it is re-requested instead.
    rerender({ decision: eligible(1) });
    expect(result.current.kind).not.toBe('ready');
    await waitFor(() => expect(pending).toHaveLength(3));
    // A transient failure of that newer request keeps discovery disabled.
    await act(async () => pending[2]!.resolve(503, { error: { code: 'X', message: 'down' } }));
    await waitFor(() => expect(result.current.kind).toBe('disabled'));
  });

  it('restores discovery only from a successful request issued after the 404', async () => {
    const pending = controlledFetch();
    const { result, rerender } = setup(eligible(1));
    await waitFor(() => expect(pending).toHaveLength(1));
    // Request A (page 1) is slow; request B (page 2, issued later) returns 404 first.
    rerender({ decision: eligible(2) });
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(404));
    await waitFor(() => expect(result.current.kind).toBe('disabled'));
    // Older request A succeeding late (even if not aborted) cannot restore anything.
    await act(async () => pending[0]!.resolve(200, page(['old'])));
    expect(result.current.kind).toBe('disabled');

    rerender({ decision: eligible(1, { verified_only: true }) });
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[2]!.resolve(200, page(['fresh'])));
    await waitFor(() => expect(ids(result.current)).toEqual(['fresh']));
  });

  it('surfaces ordinary errors with a retry that is the only extra request', async () => {
    const pending = controlledFetch();
    const { result } = setup(eligible(1));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(500, { error: { code: 'X', message: 'boom' } }));
    await waitFor(() => expect(result.current.kind).toBe('error'));
    const view = result.current;
    act(() => {
      if (view.kind === 'error') {
        view.retry();
        view.retry();
      }
    });
    await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(2));
    // Repeated retry clicks cancel/replace rather than stacking up uncontrolled requests.
    expect(pending.slice(1).filter((p) => !p.aborted())).toHaveLength(1);
    await act(async () => pending.at(-1)!.resolve(200, page(['ok'])));
    await waitFor(() => expect(ids(result.current)).toEqual(['ok']));
  });
});

// ---- T-26 acceptance corrections: T-25M cutoff invariant and applied_bbox confirmation ------

const AREA: MapBounds = { west: 88.6, south: 27.3, east: 88.7, north: 27.4 };
const AREA_WIRE = '88.6,27.3,88.7,27.4';
const OTHER_AREA: MapBounds = { west: 88.5, south: 27.2, east: 88.65, north: 27.35 };

function areaDecision(bounds: MapBounds, p = 1, extra: Record<string, unknown> = {}) {
  return {
    status: 'eligible',
    params: normalizeSearchParams({ page: p, ...extra }),
    bounds,
  } as SearchRequestDecision;
}

function confirmed(body: ReturnType<typeof page>, appliedBbox: unknown) {
  return { ...body, applied_bbox: appliedBbox };
}

const sentBbox = (p: Pending) => new URL(p.url, 'http://localhost').searchParams.get('bbox');

describe('T-26 discovery-disabled cutoff (reuses the T-25M invariant)', () => {
  it('ignores successes from every request already issued when the 404 arrives (concurrent filter sets)', async () => {
    const client = newClient();
    const pending = controlledFetch();
    const a = setup(eligible(1), client);
    await waitFor(() => expect(pending).toHaveLength(1));
    const b = setup(eligible(1, { verified_only: true }), client);
    await waitFor(() => expect(pending).toHaveLength(2));
    // A (issued first) returns 404; B (issued before that 404 arrived) then succeeds.
    await act(async () => pending[0]!.resolve(404));
    await waitFor(() => expect(a.result.current.kind).toBe('disabled'));
    await act(async () => pending[1]!.resolve(200, page(['b-pre-cutoff'])));
    await new Promise((r) => setTimeout(r, 10));
    expect(b.result.current.kind).toBe('disabled');
    expect(a.result.current.kind).toBe('disabled');

    // Legitimate recovery: a validated success from a request issued after the cutoff.
    b.rerender({ decision: eligible(1, { verified_only: true, min_rent: 1000 }) });
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[2]!.resolve(200, page(['fresh'])));
    await waitFor(() => expect(ids(b.result.current)).toEqual(['fresh']));
  });

  it('ignores late pagination and concurrent viewport successes issued before the 404', async () => {
    const client = newClient();
    const pending = controlledFetch();
    // The disabling request is issued first; the others start before its 404 arrives.
    const disabler = setup(eligible(1, { gender_policy: 'girls' }), client);
    await waitFor(() => expect(pending).toHaveLength(1));
    const pageTwo = setup(eligible(2), client);
    const areaX = setup(areaDecision(AREA), client);
    const areaY = setup(areaDecision(OTHER_AREA), client);
    await waitFor(() => expect(pending).toHaveLength(4));
    await act(async () => pending[0]!.resolve(404));
    await waitFor(() => expect(disabler.result.current.kind).toBe('disabled'));
    await act(async () => {
      pending[1]!.resolve(200, page(['late-page-2'], 24, 2));
      pending[2]!.resolve(200, confirmed(page(['x']), AREA_WIRE));
      pending[3]!.resolve(200, confirmed(page(['y']), '88.5,27.2,88.65,27.35'));
    });
    await new Promise((r) => setTimeout(r, 10));
    for (const hook of [pageTwo, areaX, areaY]) expect(hook.result.current.kind).toBe('disabled');
  });

  it('re-latches on repeated disabling events and recovers only after the latest cutoff', async () => {
    const client = newClient();
    const pending = controlledFetch();
    const first = setup(eligible(1), client);
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(404));
    await waitFor(() => expect(first.result.current.kind).toBe('disabled'));
    first.rerender({ decision: eligible(1, { verified_only: true }) });
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(200, page(['recovered'])));
    await waitFor(() => expect(ids(first.result.current)).toEqual(['recovered']));

    // Second disabling event while another request is in flight.
    const second = setup(eligible(1, { min_rent: 900 }), client);
    const running = setup(eligible(1, { min_rent: 500 }), client);
    await waitFor(() => expect(pending).toHaveLength(4));
    await act(async () => pending[2]!.resolve(404));
    await waitFor(() => expect(first.result.current.kind).toBe('disabled'));
    await act(async () => pending[3]!.resolve(200, page(['pre-second-cutoff'])));
    await new Promise((r) => setTimeout(r, 10));
    expect(running.result.current.kind).toBe('disabled');
    expect(second.result.current.kind).toBe('disabled');
    // Cached post-first-cutoff data is also hidden after the second cutoff.
    expect(first.result.current.kind).not.toBe('ready');
  });

  it('ignores obsolete and aborted 404 responses', async () => {
    const client = newClient();
    const pending = controlledFetch({ ignoreAbort: true });
    const older = setup(eligible(1), client);
    await waitFor(() => expect(pending).toHaveLength(1));
    const newer = setup(eligible(1, { verified_only: true }), client);
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(200, page(['newer'])));
    await waitFor(() => expect(ids(newer.result.current)).toEqual(['newer']));
    // An obsolete 404 (older than the latest success) does not disable discovery.
    await act(async () => pending[0]!.resolve(404));
    await new Promise((r) => setTimeout(r, 10));
    expect(ids(newer.result.current)).toEqual(['newer']);
    void older;

    // An aborted request's 404 never latches, even if the transport still delivers it.
    const aborted = setup(eligible(1, { min_rent: 1 }), client);
    await waitFor(() => expect(pending).toHaveLength(3));
    aborted.rerender({ decision: eligible(1, { min_rent: 2 }) });
    await waitFor(() => expect(pending).toHaveLength(4));
    expect(pending[2]!.aborted()).toBe(true);
    await act(async () => pending[2]!.resolve(404));
    await act(async () => pending[3]!.resolve(200, page(['after-abort'])));
    await waitFor(() => expect(ids(aborted.result.current)).toEqual(['after-abort']));
    expect(ids(newer.result.current)).toEqual(['newer']);
  });

  it('keeps discovery closed for malformed or unconfirmed successes, cache writes and failed refreshes', async () => {
    const client = newClient();
    const pending = controlledFetch();
    const hook = setup(eligible(1), client);
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(404));
    await waitFor(() => expect(hook.result.current.kind).toBe('disabled'));

    hook.rerender({ decision: eligible(1, { verified_only: true }) });
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(200, { items: 'nope', total: 1 }));
    await waitFor(() => expect(hook.result.current.kind).toBe('disabled'));

    hook.rerender({ decision: areaDecision(AREA) });
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[2]!.resolve(200, page(['unconfirmed-area'])));
    await waitFor(() => expect(hook.result.current.kind).toBe('disabled'));

    // Direct cache writes cannot establish availability or bypass the cutoff.
    act(() => {
      client.setQueriesData({ queryKey: GUARDED_SEARCH_KEY_ROOT }, page(['forged']));
    });
    expect(hook.result.current.kind).toBe('disabled');

    hook.rerender({ decision: eligible(1, { min_rent: 3 }) });
    await waitFor(() => expect(pending).toHaveLength(4));
    await act(async () => pending[3]!.resolve(503, { error: { code: 'X', message: 'down' } }));
    await waitFor(() => expect(hook.result.current.kind).toBe('disabled'));
  });

  it('does not show cached pre-cutoff results on remount; it re-requests them', async () => {
    const client = newClient();
    const pending = controlledFetch();
    const cached = setup(eligible(1, { verified_only: true }), client);
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(200, page(['cached'])));
    await waitFor(() => expect(ids(cached.result.current)).toEqual(['cached']));
    cached.unmount();

    const disabler = setup(eligible(1), client);
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(404));
    await waitFor(() => expect(disabler.result.current.kind).toBe('disabled'));

    const remounted = setup(eligible(1, { verified_only: true }), client);
    expect(remounted.result.current.kind).not.toBe('ready');
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[2]!.resolve(200, page(['refetched'])));
    await waitFor(() => expect(ids(remounted.result.current)).toEqual(['refetched']));
  });
});

describe('T-26 recovery of filter sets still on screen', () => {
  it('re-requests a pre-cutoff page once after recovery and never loops on failure', async () => {
    const client = newClient();
    const pending = controlledFetch();
    const onScreen = setup(eligible(1, { verified_only: true }), client);
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(200, page(['shown-before'])));
    await waitFor(() => expect(ids(onScreen.result.current)).toEqual(['shown-before']));

    const other = setup(eligible(1), client);
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(404));
    await waitFor(() => expect(onScreen.result.current.kind).toBe('disabled'));

    other.rerender({ decision: eligible(1, { min_rent: 7 }) });
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[2]!.resolve(200, page(['recovered'])));
    // Recovery: the still-mounted filter set is re-requested exactly once...
    await waitFor(() => expect(pending).toHaveLength(4));
    await act(async () => pending[3]!.resolve(503, { error: { code: 'X', message: 'down' } }));
    await waitFor(() => expect(onScreen.result.current.kind).toBe('error'));
    await new Promise((r) => setTimeout(r, 30));
    expect(pending).toHaveLength(4); // ...and a failure does not trigger a refetch loop.
    const view = onScreen.result.current;
    act(() => {
      if (view.kind === 'error') view.retry();
    });
    await waitFor(() => expect(pending).toHaveLength(5));
    await act(async () => pending[4]!.resolve(200, page(['after-retry'])));
    await waitFor(() => expect(ids(onScreen.result.current)).toEqual(['after-retry']));
  });
});

describe('T-26 applied_bbox confirmation (mixed API deployments)', () => {
  it('sends the canonical area and accepts only a matching confirmation', async () => {
    const pending = controlledFetch();
    const hook = setup(areaDecision(AREA));
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(sentBbox(pending[0]!)).toBe(AREA_WIRE);
    await act(async () =>
      pending[0]!.resolve(200, confirmed(page(['inside']), '88.60,27.30,88.70,27.40')),
    );
    await waitFor(() => expect(ids(hook.result.current)).toEqual(['inside']));
  });

  it.each([
    ['absent (older API ignored bbox)', undefined],
    ['null', null],
    ['malformed', 'abc'],
    ['wrong type', [88.6, 27.3, 88.7, 27.4]],
    ['mismatched', '88,27,89,28'],
    ['zero-area', '88.6,27.3,88.6,27.4'],
  ])('rejects an %s confirmation without exposing rows or counts', async (_label, applied) => {
    const pending = controlledFetch();
    const hook = setup(areaDecision(AREA));
    await waitFor(() => expect(pending).toHaveLength(1));
    const body: Record<string, unknown> = {
      ...page(['outside-0-0', 'other'], 61),
    };
    if (applied !== undefined) body.applied_bbox = applied;
    await act(async () => pending[0]!.resolve(200, body));
    await waitFor(() => expect(hook.result.current.kind).toBe('area-unconfirmed'));
    const view = hook.result.current as unknown as Record<string, unknown>;
    expect(view.data).toBeUndefined();

    // Retry re-sends the same area constraint; it never falls back to an unrestricted search.
    act(() => (view.retry as () => void)());
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(sentBbox(pending[1]!)).toBe(AREA_WIRE);
    await act(async () => pending[1]!.resolve(200, confirmed(page(['inside']), AREA_WIRE)));
    await waitFor(() => expect(ids(hook.result.current)).toEqual(['inside']));
  });

  it('keeps ordinary (no bbox) searches compatible with older API revisions', async () => {
    const pending = controlledFetch();
    const hook = setup(eligible(1));
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(sentBbox(pending[0]!)).toBeNull();
    await act(async () => pending[0]!.resolve(200, page(['plain'])));
    await waitFor(() => expect(ids(hook.result.current)).toEqual(['plain']));
  });

  it('keeps older Web clients (main: shared search client, no bbox) working with the newer API', async () => {
    const pending = controlledFetch();
    const result = searchPublicProperties({ verified_only: true });
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(sentBbox(pending[0]!)).toBeNull();
    // The newer API never adds applied_bbox without bbox; even if present it is tolerated.
    pending[0]!.resolve(200, confirmed(page(['ok']), AREA_WIRE));
    await expect(result).resolves.toMatchObject({ items: [{ id: 'ok' }], total: 1 });
  });

  it('re-validates cached area pages and later pages of the same area', async () => {
    const client = newClient();
    const pending = controlledFetch();
    const hook = setup(areaDecision(AREA, 1), client);
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(200, confirmed(page(['p1'], 24), AREA_WIRE)));
    await waitFor(() => expect(ids(hook.result.current)).toEqual(['p1']));
    hook.rerender({ decision: areaDecision(AREA, 2) });
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(sentBbox(pending[1]!)).toBe(AREA_WIRE);
    // An older API instance behind the load balancer serves page 2 without confirmation.
    await act(async () => pending[1]!.resolve(200, page(['p2-unrestricted'], 61, 2)));
    await waitFor(() => expect(hook.result.current.kind).toBe('area-unconfirmed'));
    // Back to the cached, confirmed page 1.
    hook.rerender({ decision: areaDecision(AREA, 1) });
    await waitFor(() => expect(ids(hook.result.current)).toEqual(['p1']));
  });
});

// ---- T-26 final corrections: response validation before authoritative success --------------

const ASTRA_MALFORMED = { items: [null], total: 1, page: 0, page_size: 0 };
const twelve = Array.from({ length: 12 }, (_, i) => `id${i}`);
const MALFORMED_BODIES: [string, unknown][] = [
  ['the reported null-item response', ASTRA_MALFORMED],
  ['a null body', null],
  ['an array body', [card('x')]],
  ['a null array member', { ...page(['a']), items: [card('a'), null] }],
  ['a non-object item', { ...page(['a']), items: ['a'] }],
  ['an item without an id', { ...page(['a']), items: [{ ...card('a'), id: undefined }] }],
  ['an item with a mistyped field', { ...page(['a']), items: [{ ...card('a'), name: 7 }] }],
  [
    'an item with a negative bed count',
    { ...page(['a']), items: [{ ...card('a'), total_available_beds: -1 }] },
  ],
  ['an item without amenities', { ...page(['a']), items: [{ ...card('a'), amenities: null }] }],
  [
    'an item with an impossible public coordinate',
    {
      ...page(['a']),
      items: [
        {
          ...card('a'),
          location: {
            location_id: 'l',
            location_name: 'n',
            public_address_text: 't',
            public_latitude: 91,
            public_longitude: 88,
            landmark: null,
            is_exact_location: false,
          },
        },
      ],
    },
  ],
  ['duplicate item ids', page(['a', 'a'])],
  ['a fractional total', { ...page(['a']), total: 1.5 }],
  ['a negative total', { ...page([]), total: -1 }],
  ['a missing total', { ...page(['a']), total: undefined }],
  ['a mismatched page', page(['a'], 1, 2)],
  ['a non-fixed page size', { ...page(['a']), page_size: 10 }],
  ['more items than the page size', page([...twelve, 'extra'], 13)],
  ['items beyond the reported total', page(['a', 'b'], 1)],
];

function fullCard(id: string, overrides: Record<string, unknown> = {}) {
  return { ...card(id), ...overrides };
}

describe('T-26 response validation before authoritative success', () => {
  it('keeps discovery closed for the reported malformed 200 and caches nothing from it', async () => {
    const client = newClient();
    const pending = controlledFetch();
    const hook = setup(eligible(1), client);
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(404));
    await waitFor(() => expect(hook.result.current.kind).toBe('disabled'));

    hook.rerender({ decision: eligible(1, { verified_only: true }) });
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(hook.result.current.kind).toBe('loading');
    await act(async () => pending[1]!.resolve(200, ASTRA_MALFORMED));
    await waitFor(() => expect(hook.result.current.kind).toBe('disabled'));
    await act(async () => {});
    expect(hook.result.current.kind).toBe('disabled');
    const cached = client
      .getQueriesData({ queryKey: GUARDED_SEARCH_KEY_ROOT })
      .map(([, data]) => data)
      .filter((data) => data !== undefined);
    expect(cached).toEqual([]);

    // A legitimate response issued after the cutoff still restores discovery.
    hook.rerender({ decision: eligible(1, { min_rent: 1 }) });
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[2]!.resolve(200, page(['fresh'])));
    await waitFor(() => expect(ids(hook.result.current)).toEqual(['fresh']));
  });

  it.each(MALFORMED_BODIES)('never recovers discovery from %s', async (_label, body) => {
    const pending = controlledFetch();
    const hook = setup(eligible(1));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(404));
    await waitFor(() => expect(hook.result.current.kind).toBe('disabled'));
    const requested = (body as { page?: unknown } | null)?.page === 2 ? 2 : 1;
    hook.rerender({ decision: eligible(requested, { verified_only: true }) });
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(hook.result.current.kind).toBe('loading');
    await act(async () => pending[1]!.resolve(200, body));
    // An accepted response would move straight from loading to ready.
    await waitFor(() => expect(hook.result.current.kind).toBe('disabled'));
    await act(async () => {});
    expect(hook.result.current.kind).toBe('disabled');
  });

  it.each(MALFORMED_BODIES)('reports %s on an ordinary search as an error', async (_l, body) => {
    const pending = controlledFetch();
    const { result } = setup(eligible(1));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(200, body));
    await waitFor(() => expect(result.current.kind).toBe('error'));
    const view = result.current;
    expect(view.kind === 'error' && (view.error as { code?: string }).code).toBe(
      'INVALID_RESPONSE',
    );
    // An ordinary retry still works and a valid response is shown.
    act(() => {
      if (view.kind === 'error') view.retry();
    });
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(200, page(['ok'])));
    await waitFor(() => expect(ids(result.current)).toEqual(['ok']));
  });

  it('rejects a confirmed area response whose body is malformed', async () => {
    const pending = controlledFetch();
    const { result } = setup(areaDecision(AREA));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () =>
      pending[0]!.resolve(200, { ...ASTRA_MALFORMED, applied_bbox: AREA_WIRE }),
    );
    await waitFor(() => expect(result.current.kind).toBe('error'));
    // A well-formed but mismatched page is still rejected, and a valid confirmed page is shown.
    const view = result.current;
    act(() => {
      if (view.kind === 'error') view.retry();
    });
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(200, confirmed(page(['in-area']), AREA_WIRE)));
    await waitFor(() => expect(ids(result.current)).toEqual(['in-area']));
  });

  it('accepts valid responses with supported nullable, omitted and later-page fields', async () => {
    const pending = controlledFetch();
    const { result, rerender } = setup(eligible(1));
    await waitFor(() => expect(pending).toHaveLength(1));
    const older = fullCard('older-api');
    delete (older as Record<string, unknown>).distance_km;
    delete (older as Record<string, unknown>).distance_is_approximate;
    delete (older as Record<string, unknown>).distance_label;
    const rich = fullCard('rich', {
      gender_policy: 'girls',
      published_at: '2026-12-10T00:00:00Z',
      starting_monthly_rent: 6500,
      sharing_types: ['single', 'double'],
      location: {
        location_id: 'l',
        location_name: 'Tadong',
        public_address_text: 'Tadong, Gangtok',
        public_latitude: -27.3,
        public_longitude: -88.6,
        landmark: null,
        is_exact_location: false,
      },
      cover_image: { url: 'https://img.invalid/a.jpg', alt_text: '' },
      amenities: [{ id: 'wifi', name: 'Wi-Fi', icon: null }],
      distance_km: 1.25,
      distance_is_approximate: true,
      distance_label: '1.3 km',
      future_field: { additive: true },
    });
    await act(async () =>
      pending[0]!.resolve(200, { ...page([]), items: [older, rich, fullCard('plain')], total: 3 }),
    );
    await waitFor(() => expect(ids(result.current)).toEqual(['older-api', 'rich', 'plain']));

    // A later full page and an empty page beyond the last are both legitimate.
    rerender({ decision: eligible(2) });
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1]!.resolve(200, page(twelve, 30, 2)));
    await waitFor(() => expect(ids(result.current)).toEqual(twelve));
    rerender({ decision: eligible(9) });
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[2]!.resolve(200, page([], 30, 9)));
    await waitFor(() => expect(ids(result.current)).toEqual([]));
  });
});
