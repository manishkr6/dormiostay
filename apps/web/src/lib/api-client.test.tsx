import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  apiClient,
  ApiError,
  bootstrapCsrf,
  clearCsrfToken,
  getStoredCsrfToken,
  requestActivity,
  setStoredCsrfToken,
} from './api-client';
import { WakingBanner } from '../components/ui/waking-banner';

afterEach(() => {
  clearCsrfToken();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const json = (data: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(data), { status, ...(headers ? { headers } : {}) });
it('prefixes resources, keeps query parameters and sends first-party credentials', async () => {
  const fetcher = vi.fn().mockResolvedValue(json({ items: [] }));
  vi.stubGlobal('fetch', fetcher);
  expect(await apiClient('/properties?page=2')).toEqual({ items: [] });
  expect(fetcher).toHaveBeenCalledWith(
    '/api/v1/properties?page=2',
    expect.objectContaining({ credentials: 'include', redirect: 'error', method: 'GET' }),
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it.each(['POST', 'PATCH', 'PUT', 'DELETE'] as const)(
  '%s obtains CSRF before sending JSON, with no write retries',
  async (method) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ token: 'test-csrf' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetcher);
    expect(await apiClient('/example', { method, body: { example: true } })).toBeUndefined();
    expect(fetcher.mock.calls[0]?.[0]).toBe('/api/v1/auth/csrf');
    const options = fetcher.mock.calls[1]?.[1] as RequestInit;
    expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('test-csrf');
    expect(options.body).toBe('{"example":true}');
    expect(options.credentials).toBe('include');
    expect(fetcher).toHaveBeenCalledTimes(2);
  },
);
it('rejects a missing CSRF token before making a write', async () => {
  const fetcher = vi.fn().mockResolvedValue(json({}));
  vi.stubGlobal('fetch', fetcher);
  await expect(apiClient('/example', { method: 'POST' })).rejects.toMatchObject({
    code: 'CSRF_UNAVAILABLE',
  });
  expect(fetcher).toHaveBeenCalledOnce();
});
it('parses standard typed errors, field errors, request id and retry-after', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Check your email',
            fields: { email: 'Invalid', ignored: 42 },
            request_id: 'req-test',
          },
        },
        422,
        { 'Retry-After': '30' },
      ),
    ),
  );
  const error = await apiClient('/example').catch((value: unknown) => value);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({
    status: 422,
    code: 'VALIDATION_ERROR',
    message: 'Check your email',
    fields: { email: 'Invalid' },
    requestId: 'req-test',
    retryAfter: '30',
  });
});
it.each([401, 403, 404, 409, 429, 500, 503])('preserves HTTP status %s', async (status) => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        json(
          { error: { code: 'EXPECTED', message: 'Safe message', fields: {}, request_id: 'req' } },
          status,
        ),
      ),
  );
  await expect(apiClient('/example')).rejects.toMatchObject({ status, code: 'EXPECTED' });
});
it('does not surface malformed server text or network details', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response('private traceback', { status: 500 }))
    .mockRejectedValueOnce(new Error('private network details'));
  vi.stubGlobal('fetch', fetcher);
  await expect(apiClient('/example')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  await expect(apiClient('/example')).rejects.toMatchObject({
    code: 'NETWORK_ERROR',
    message: 'Unable to connect. Check your connection and try again.',
  });
});
it.each([
  'https://external.invalid/api',
  '//external.invalid',
  '/../healthz',
  '/%2e%2e/healthz',
  '/foo\\bar',
  '/%2f%2fexternal.invalid',
  '/api/v1/example',
  '/example#fragment',
])('rejects unsafe resource %s without fetching', async (path) => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  await expect(apiClient(path)).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it('shows wake-up after four seconds and clears only after all slow requests finish', async () => {
  vi.useFakeTimers();
  let first!: (response: Response) => void;
  let second!: (response: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            first = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            second = resolve;
          }),
      ),
  );
  render(<WakingBanner />);
  const a = apiClient('/a');
  const b = apiClient('/b');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3999);
  });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2);
  });
  expect(screen.getByRole('status')).toHaveTextContent(
    'Waking things up… this can take up to a minute.',
  );
  await act(async () => {
    first(json({}));
    await a;
  });
  expect(screen.getByRole('status')).toBeVisible();
  await act(async () => {
    second(json({}));
    await b;
  });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(requestActivity.getSnapshot()).toBe(false);
});
it('times out and cleans up the banner, with caller cancellation preserved', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, options: RequestInit) =>
        new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    ),
  );
  const pending = apiClient('/slow', { timeoutMs: 5000 });
  const assertion = expect(pending).rejects.toMatchObject({ code: 'TIMEOUT' });
  await vi.advanceTimersByTimeAsync(5001);
  await assertion;
  expect(requestActivity.getSnapshot()).toBe(false);
  const controller = new AbortController();
  const cancelled = apiClient('/cancelled', { signal: controller.signal });
  const cancellation = expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
  controller.abort();
  await cancellation;
  expect(requestActivity.getSnapshot()).toBe(false);
});
it('fast errors never leave a delayed wake-up notification', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  await expect(apiClient('/example')).rejects.toBeInstanceOf(ApiError);
  await vi.advanceTimersByTimeAsync(5000);
  expect(requestActivity.getSnapshot()).toBe(false);
});

it.each(
  (['GET response', 'CSRF response', 'write response'] as const).flatMap((phase) =>
    (['cancel', 'timeout'] as const).map((stop) => ({ phase, stop })),
  ),
)(
  '$stop during $phase JSON reading preserves cancellation/deadline semantics',
  async ({ phase, stop }) => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const reason = new DOMException('Navigation cancelled the request', 'AbortError');
    let reading!: () => void;
    const started = new Promise<void>((resolve) => {
      reading = resolve;
    });
    const fetcher = vi.fn(async (url: string, options: RequestInit) => {
      if (phase === 'write response' && url.endsWith('/auth/csrf'))
        return json({ token: 'test-csrf' });
      return {
        status: 200,
        ok: true,
        headers: new Headers(),
        json: () =>
          new Promise((_resolve, reject) => {
            reading();
            options.signal?.addEventListener('abort', () => reject(options.signal?.reason), {
              once: true,
            });
          }),
      };
    });
    vi.stubGlobal('fetch', fetcher);
    const pending = apiClient('/example', {
      method: phase === 'GET response' ? 'GET' : 'POST',
      signal: controller.signal,
      timeoutMs: 5000,
    }).catch((error: unknown) => error);
    await started;
    await vi.advanceTimersByTimeAsync(4001);
    expect(requestActivity.getSnapshot()).toBe(true);
    if (stop === 'cancel') {
      controller.abort(reason);
      expect(await pending).toBe(reason);
    } else {
      await vi.advanceTimersByTimeAsync(1000);
      expect(await pending).toMatchObject({ name: 'ApiError', code: 'TIMEOUT', status: 0 });
    }
    expect(fetcher).toHaveBeenCalledTimes(phase === 'write response' ? 2 : 1);
    expect(requestActivity.getSnapshot()).toBe(false);
    await vi.advanceTimersByTimeAsync(65_000);
    expect(requestActivity.getSnapshot()).toBe(false);
  },
);

it('bootstraps, stores, reads, and clears CSRF token in memory without exposing credentials', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(json({ token: 'bootstrap-token-xyz' }));
  vi.stubGlobal('fetch', fetcher);

  expect(getStoredCsrfToken()).toBeNull();
  const token = await bootstrapCsrf();
  expect(token).toBe('bootstrap-token-xyz');
  expect(getStoredCsrfToken()).toBe('bootstrap-token-xyz');
  expect(fetcher).toHaveBeenCalledWith(
    '/api/v1/auth/csrf',
    expect.objectContaining({ credentials: 'include', redirect: 'error' }),
  );

  clearCsrfToken();
  expect(getStoredCsrfToken()).toBeNull();

  setStoredCsrfToken('manual-token');
  expect(getStoredCsrfToken()).toBe('manual-token');
});

it('coalesces simultaneous bootstrapCsrf requests and injects X-CSRF-Token on mutations', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json({ token: 'coalesced-tok' }))
    .mockResolvedValueOnce(json({ id: '1' }))
    .mockResolvedValueOnce(json({ id: '2' }));
  vi.stubGlobal('fetch', fetcher);

  const [r1, r2] = await Promise.all([
    apiClient('/auth/signup', { method: 'POST', body: { a: 1 } }),
    apiClient('/auth/signup', { method: 'POST', body: { a: 2 } }),
  ]);

  expect(r1).toEqual({ id: '1' });
  expect(r2).toEqual({ id: '2' });
  // 1 CSRF bootstrap + 2 POSTs = 3 fetches total (no duplicate bootstrap)
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(fetcher.mock.calls[0]?.[0]).toBe('/api/v1/auth/csrf');
  const postHeaders = fetcher.mock.calls[1]?.[1]?.headers as Headers;
  expect(postHeaders.get('X-CSRF-Token')).toBe('coalesced-tok');
});

it('clears stored CSRF token after login/logout and on 403 CSRF rejection without retrying', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json({ token: 'anon-tok' }))
    .mockResolvedValueOnce(json({ user: { id: 'u1' } }))
    .mockResolvedValueOnce(json({ token: 'sess-tok' }))
    .mockResolvedValueOnce(
      json({ error: { code: 'CSRF_TOKEN_INVALID', message: 'Invalid CSRF' } }, 403),
    );
  vi.stubGlobal('fetch', fetcher);

  await apiClient('/auth/login', { method: 'POST', body: { email: 'a@b.com' } });
  expect(getStoredCsrfToken()).toBeNull();

  await expect(apiClient('/auth/logout', { method: 'POST' })).rejects.toMatchObject({
    status: 403,
    code: 'CSRF_TOKEN_INVALID',
  });
  expect(getStoredCsrfToken()).toBeNull();
  // No automatic replay after 403
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it('rejects bootstrapCsrf if /auth/csrf fails or returns non-record data', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(json({ invalid: true }));
  vi.stubGlobal('fetch', fetcher);

  await expect(bootstrapCsrf()).rejects.toMatchObject({
    code: 'CSRF_UNAVAILABLE',
  });
});

it('prevents stale bootstrap from polluting cache or mutations across query-bearing transitions and body-parse failures', async () => {
  const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  // Case A: Old bootstrap starts before query-bearing login; fresh bootstrap finishes first, then old resolves
  const oldBoot = deferred<Response>();
  const freshBoot = deferred<Response>();
  let csrfBootCount = 0;
  const fetcher = vi.fn<typeof fetch>((input) => {
    const url = String(input);
    if (url === '/api/v1/auth/csrf') {
      csrfBootCount += 1;
      return csrfBootCount === 1 ? oldBoot.promise : freshBoot.promise;
    }
    if (url.startsWith('/api/v1/auth/login')) {
      return Promise.resolve(json({ user: { id: 'u1' } }));
    }
    return Promise.resolve(json({ ok: true }));
  });
  vi.stubGlobal('fetch', fetcher);

  const staleWaiter = bootstrapCsrf();
  await apiClient(
    '/auth/login?next=/dashboard',
    { method: 'POST', body: { email: 'a@b.com' } },
    false,
  );
  expect(getStoredCsrfToken()).toBeNull();

  const freshWaiter = bootstrapCsrf();
  freshBoot.resolve(json({ token: 'fresh-sess-tok' }));
  await expect(freshWaiter).resolves.toBe('fresh-sess-tok');
  expect(getStoredCsrfToken()).toBe('fresh-sess-tok');

  oldBoot.resolve(json({ token: 'stale-anon-tok' }));
  await expect(staleWaiter).rejects.toMatchObject({ code: 'CSRF_STALE' });
  expect(getStoredCsrfToken()).toBe('fresh-sess-tok');

  // Case B: Successful query-bearing logout with malformed JSON body still clears CSRF token
  fetcher.mockResolvedValueOnce(
    new Response('not-json', { status: 200, headers: { 'Content-Type': 'application/json' } }),
  );
  await expect(apiClient('/auth/logout?reason=manual', { method: 'POST' })).rejects.toMatchObject({
    code: 'INVALID_RESPONSE',
  });
  expect(getStoredCsrfToken()).toBeNull();
});

it('decouples shared bootstrap waiter cancellation and recovers after bootstrap failure', async () => {
  vi.useFakeTimers();
  let resolveBoot!: (value: Response) => void;
  let bootCalls = 0;
  const fetcher = vi.fn<typeof fetch>((input) => {
    if (String(input) === '/api/v1/auth/csrf') {
      bootCalls += 1;
      if (bootCalls === 1) {
        return new Promise<Response>((res) => {
          resolveBoot = res;
        });
      }
      if (bootCalls === 2) {
        return Promise.reject(new Error('network down'));
      }
      return Promise.resolve(json({ token: 'recovered-tok' }));
    }
    return Promise.resolve(json({ ok: true }));
  });
  vi.stubGlobal('fetch', fetcher);

  // 1. First waiter cancels while second remains active -> second succeeds and sends its write
  const c1 = new AbortController();
  const c2 = new AbortController();
  const p1 = apiClient('/visits', { method: 'POST', body: { a: 1 }, signal: c1.signal });
  const p2 = apiClient('/visits', { method: 'POST', body: { a: 2 }, signal: c2.signal });

  c1.abort();
  await expect(p1).rejects.toThrow();

  resolveBoot(json({ token: 'shared-tok-1' }));
  await expect(p2).resolves.toEqual({ ok: true });
  const visitCalls = fetcher.mock.calls.filter((c) => String(c[0]) === '/api/v1/visits');
  expect(visitCalls).toHaveLength(1);
  expect((visitCalls[0]?.[1]?.headers as Headers).get('X-CSRF-Token')).toBe('shared-tok-1');

  // 1b. Second waiter cancels while first remains active -> first succeeds
  clearCsrfToken();
  bootCalls = 0;
  const c1b = new AbortController();
  const c2b = new AbortController();
  const p1b = apiClient('/visits', { method: 'POST', body: { a: 10 }, signal: c1b.signal });
  const p2b = apiClient('/visits', { method: 'POST', body: { a: 20 }, signal: c2b.signal });
  c2b.abort();
  await expect(p2b).rejects.toThrow();
  resolveBoot(json({ token: 'shared-tok-1b' }));
  await expect(p1b).resolves.toEqual({ ok: true });

  // 2. Shorter timeout on second waiter rejects promptly while first remains active
  clearCsrfToken();
  bootCalls = 0;
  const pLong = apiClient('/visits', { method: 'POST', body: { a: 3 }, timeoutMs: 20_000 });
  const pShort = apiClient('/visits', { method: 'POST', body: { a: 4 }, timeoutMs: 1_000 });
  const shortAssertion = expect(pShort).rejects.toMatchObject({ code: 'TIMEOUT' });
  await vi.advanceTimersByTimeAsync(1_100);
  await shortAssertion;
  resolveBoot(json({ token: 'shared-tok-2' }));
  await expect(pLong).resolves.toEqual({ ok: true });

  // 3. Failed bootstrap cleans up and recovers on subsequent write
  clearCsrfToken();
  await expect(apiClient('/visits', { method: 'POST', body: { a: 5 } })).rejects.toMatchObject({
    code: 'NETWORK_ERROR',
  });
  await expect(apiClient('/visits', { method: 'POST', body: { a: 6 } })).resolves.toEqual({
    ok: true,
  });
  expect(getStoredCsrfToken()).toBe('recovered-tok');
});

it('blocks Race A final mutation dispatch generation guard across normal CSRF-enabled transitions', async () => {
  const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  // Scenario:
  // 1. Normal CSRF-enabled login transition acquires 'anon-gen0-tok' and awaits loginResp.
  // 2. Context is cleared, so a protected POST /visits starts boot1.
  // 3. boot1's response resolves; while boot1's payload is read, loginResp resolves so login's
  //    clearCsrfToken() runs AFTER boot1 passes isBootstrapEntryActive() but BEFORE blockedVisit
  //    reaches the final dispatch guard (acquired.generation !== csrfGeneration).
  const loginResp = deferred<Response>();
  const loginDispatched = deferred<void>();
  const boot1 = deferred<Response>();
  let bootCalls = 0;
  const dispatchedVisits: string[] = [];

  const fetcher = vi.fn<typeof fetch>((input, init) => {
    const url = String(input);
    const headers = init?.headers as Headers | undefined;
    if (url === '/api/v1/auth/csrf') {
      bootCalls += 1;
      if (bootCalls === 1) return Promise.resolve(json({ token: 'anon-gen0-tok' }));
      if (bootCalls === 2) return boot1.promise;
      return Promise.resolve(json({ token: 'fresh-gen2-tok' }));
    }
    if (url.startsWith('/api/v1/auth/login')) {
      loginDispatched.resolve();
      return loginResp.promise;
    }
    if (url === '/api/v1/visits') {
      dispatchedVisits.push(headers?.get('X-CSRF-Token') ?? '');
      return Promise.resolve(json({ ok: true }));
    }
    return Promise.resolve(json({}));
  });
  vi.stubGlobal('fetch', fetcher);

  const loginTransition = apiClient('/auth/login?next=/home', {
    method: 'POST',
    body: { email: 'a@b.com' },
  });
  await loginDispatched.promise;
  clearCsrfToken();

  const blockedVisit = apiClient('/visits', { method: 'POST', body: { id: 1 } });

  const bootPayload: Record<string, unknown> = {};
  Object.defineProperty(bootPayload, 'token', {
    enumerable: true,
    get() {
      loginResp.resolve(json({ user: { id: 'u1' } }));
      return 'stale-gen1-tok';
    },
  });
  const boot1Resp = new Response(JSON.stringify({ token: 'stale-gen1-tok' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  boot1Resp.json = async () => bootPayload;
  boot1.resolve(boot1Resp);

  await expect(loginTransition).resolves.toEqual({ user: { id: 'u1' } });
  await expect(blockedVisit).rejects.toMatchObject({ code: 'CSRF_STALE' });
  expect(dispatchedVisits).toHaveLength(0);

  // Subsequent mutation obtains fresh-gen2-tok and dispatches cleanly without replay
  await expect(apiClient('/visits', { method: 'POST', body: { id: 2 } })).resolves.toEqual({
    ok: true,
  });
  expect(dispatchedVisits).toEqual(['fresh-gen2-tok']);
});

it('blocks Race C detached bootstrap publication after replacement with complete response processing', async () => {
  const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  const detachedBoot = deferred<Response>();
  const replacementBoot = deferred<Response>();
  const detachedTokenAccessed = deferred<void>();
  let bootIdx = 0;
  const dispatchedVisits: string[] = [];

  const fetcher = vi.fn<typeof fetch>((input, init) => {
    const url = String(input);
    const headers = init?.headers as Headers | undefined;
    if (url === '/api/v1/auth/csrf') {
      bootIdx += 1;
      return bootIdx === 1 ? detachedBoot.promise : replacementBoot.promise;
    }
    if (url === '/api/v1/visits') {
      dispatchedVisits.push(headers?.get('X-CSRF-Token') ?? '');
      return Promise.resolve(json({ ok: true }));
    }
    return Promise.resolve(json({}));
  });
  vi.stubGlobal('fetch', fetcher);

  // 1. Start a protected mutation whose caller cancels, detaching boot1
  const cancelController = new AbortController();
  const cancelledMutation = apiClient('/visits', {
    method: 'POST',
    body: { id: 'cancelled' },
    signal: cancelController.signal,
  });
  cancelController.abort();
  await expect(cancelledMutation).rejects.toThrow();

  // 2. Replacement bootstrap obtains a fresh token
  const freshPromise = bootstrapCsrf();
  replacementBoot.resolve(json({ token: 'replacement-tok' }));
  await expect(freshPromise).resolves.toBe('replacement-tok');
  expect(getStoredCsrfToken()).toBe('replacement-tok');

  // 3. Release detached response with a tracked token getter so we deterministically wait
  //    until fetch, response.json(), and bootstrapCsrfWithGeneration()'s guard/publication run.
  const detachedPayload: Record<string, unknown> = {};
  Object.defineProperty(detachedPayload, 'token', {
    enumerable: true,
    get() {
      detachedTokenAccessed.resolve();
      return 'detached-old-tok';
    },
  });
  const detachedResp = new Response(JSON.stringify({ token: 'detached-old-tok' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  detachedResp.json = async () => detachedPayload;
  detachedBoot.resolve(detachedResp);

  await detachedTokenAccessed.promise;
  await Promise.resolve();

  // Replacement token remains cached; obsolete token was never published
  expect(getStoredCsrfToken()).toBe('replacement-tok');

  // Subsequent protected mutation transmits replacement-tok and cancelled mutation never dispatched
  await expect(apiClient('/visits', { method: 'POST', body: { id: 'ok' } })).resolves.toEqual({
    ok: true,
  });
  expect(dispatchedVisits).toEqual(['replacement-tok']);
});

it('preserves Race B and prevents delayed unscoped csrf=false 403 from invalidating newer context', async () => {
  const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  const delayedUnscoped403 = deferred<Response>();
  const dispatchedVisits: string[] = [];
  let csrfCalls = 0;

  const fetcher = vi.fn<typeof fetch>((input, init) => {
    const url = String(input);
    const headers = init?.headers as Headers | undefined;
    if (url === '/api/v1/public-action') {
      return delayedUnscoped403.promise;
    }
    if (url === '/api/v1/auth/csrf') {
      csrfCalls += 1;
      return Promise.resolve(json({ token: csrfCalls === 1 ? 'anon-tok-1' : 'fresh-sess-tok' }));
    }
    if (url === '/api/v1/auth/login') {
      return Promise.resolve(json({ user: { id: 'u1' } }));
    }
    if (url === '/api/v1/visits') {
      dispatchedVisits.push(headers?.get('X-CSRF-Token') ?? '');
      return Promise.resolve(json({ ok: true }));
    }
    return Promise.resolve(json({}));
  });
  vi.stubGlobal('fetch', fetcher);

  // 1. Start a request with automatic CSRF disabled (csrf = false)
  const unscopedReq = apiClient('/public-action', { method: 'POST', body: { step: 1 } }, false);

  // 2. Complete a legitimate CSRF-enabled login transition and obtain fresh CSRF token
  await expect(
    apiClient('/auth/login', { method: 'POST', body: { email: 'a@b.com' } }),
  ).resolves.toEqual({ user: { id: 'u1' } });
  expect(getStoredCsrfToken()).toBeNull();

  await expect(bootstrapCsrf()).resolves.toBe('fresh-sess-tok');
  expect(getStoredCsrfToken()).toBe('fresh-sess-tok');
  expect(csrfCalls).toBe(2);

  // 3. Release old unscoped request's 403 CSRF_TOKEN_INVALID -> fresh token MUST stay cached
  delayedUnscoped403.resolve(
    json({ error: { code: 'CSRF_TOKEN_INVALID', message: 'Invalid CSRF' } }, 403),
  );
  await expect(unscopedReq).rejects.toMatchObject({ status: 403, code: 'CSRF_TOKEN_INVALID' });
  expect(getStoredCsrfToken()).toBe('fresh-sess-tok');

  // 4. Protected mutation uses cached fresh-sess-tok with NO extra bootstrap or replay
  await expect(apiClient('/visits', { method: 'POST', body: { id: 1 } })).resolves.toEqual({
    ok: true,
  });
  expect(dispatchedVisits).toEqual(['fresh-sess-tok']);
  expect(csrfCalls).toBe(2);
});

it('blocks Race A fresh-first completion order across normal CSRF-enabled transition with waiting protected mutation', async () => {
  const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  const loginResp = deferred<Response>();
  const loginDispatched = deferred<void>();
  const oldBoot = deferred<Response>();
  const freshBoot = deferred<Response>();
  let csrfCalls = 0;
  const dispatchedVisits: string[] = [];

  const fetcher = vi.fn<typeof fetch>((input, init) => {
    const url = String(input);
    const headers = init?.headers as Headers | undefined;
    if (url === '/api/v1/auth/csrf') {
      csrfCalls += 1;
      if (csrfCalls === 1) return Promise.resolve(json({ token: 'anon-gen0-tok' }));
      if (csrfCalls === 2) return oldBoot.promise;
      return freshBoot.promise;
    }
    if (url.startsWith('/api/v1/auth/login')) {
      loginDispatched.resolve();
      return loginResp.promise;
    }
    if (url === '/api/v1/visits') {
      dispatchedVisits.push(headers?.get('X-CSRF-Token') ?? '');
      return Promise.resolve(json({ ok: true }));
    }
    return Promise.resolve(json({}));
  });
  vi.stubGlobal('fetch', fetcher);

  // 1. Start normal CSRF-enabled login transition; wait until it dispatches with anon-gen0-tok
  const loginTransition = apiClient('/auth/login?next=/home', {
    method: 'POST',
    body: { email: 'a@b.com' },
  });
  await loginDispatched.promise;
  clearCsrfToken();

  // 2. Start waiting protected mutation on oldBoot
  const staleVisit = apiClient('/visits', { method: 'POST', body: { id: 'stale' } });

  // 3. Normal CSRF-enabled login transition completes -> new generation
  loginResp.resolve(json({ user: { id: 'u1' } }));
  await expect(loginTransition).resolves.toEqual({ user: { id: 'u1' } });
  expect(getStoredCsrfToken()).toBeNull();

  // 4. Fresh-first: fresh mutation bootstraps and completes BEFORE oldBoot resolves
  const freshVisit = apiClient('/visits', { method: 'POST', body: { id: 'fresh' } });
  freshBoot.resolve(json({ token: 'fresh-gen2-tok' }));
  await expect(freshVisit).resolves.toEqual({ ok: true });
  expect(getStoredCsrfToken()).toBe('fresh-gen2-tok');

  // 5. Now oldBoot completes late -> staleVisit rejects, never dispatches, never overwrites cache
  oldBoot.resolve(json({ token: 'obsolete-gen1-tok' }));
  await expect(staleVisit).rejects.toMatchObject({ code: 'CSRF_STALE' });
  expect(getStoredCsrfToken()).toBe('fresh-gen2-tok');
  expect(dispatchedVisits).toEqual(['fresh-gen2-tok']);
  expect(csrfCalls).toBe(3);
});

it('prevents delayed 403 from ordinary CSRF-enabled protected mutation from invalidating newer session token', async () => {
  const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  const delayed403 = deferred<Response>();
  const oldVisitDispatched = deferred<void>();
  let csrfCalls = 0;
  let visitCalls = 0;
  const dispatchedVisits: string[] = [];

  const fetcher = vi.fn<typeof fetch>((input, init) => {
    const url = String(input);
    const headers = init?.headers as Headers | undefined;
    if (url === '/api/v1/auth/csrf') {
      csrfCalls += 1;
      return Promise.resolve(json({ token: csrfCalls === 1 ? 'old-tok' : 'fresh-tok-2' }));
    }
    if (url.startsWith('/api/v1/auth/logout')) {
      return Promise.resolve(json({ status: 'ok' }));
    }
    if (url === '/api/v1/visits') {
      visitCalls += 1;
      dispatchedVisits.push(headers?.get('X-CSRF-Token') ?? '');
      if (visitCalls === 1) {
        oldVisitDispatched.resolve();
        return delayed403.promise;
      }
      return Promise.resolve(json({ ok: true }));
    }
    return Promise.resolve(json({}));
  });
  vi.stubGlobal('fetch', fetcher);

  // 1. Obtain old-tok and dispatch ordinary CSRF-enabled protected mutation
  await expect(bootstrapCsrf()).resolves.toBe('old-tok');
  const oldProtectedMut = apiClient('/visits', { method: 'POST', body: { id: 'old' } });
  await oldVisitDispatched.promise;
  expect(dispatchedVisits).toEqual(['old-tok']);

  // 2. Complete normal CSRF-enabled logout transition and obtain fresh token
  await expect(apiClient('/auth/logout?reason=switch', { method: 'POST' })).resolves.toEqual({
    status: 'ok',
  });
  expect(getStoredCsrfToken()).toBeNull();

  await expect(bootstrapCsrf()).resolves.toBe('fresh-tok-2');
  expect(getStoredCsrfToken()).toBe('fresh-tok-2');
  expect(csrfCalls).toBe(2);

  // 3. Release delayed 403 from oldProtectedMut -> newer token remains cached
  delayed403.resolve(json({ error: { code: 'CSRF_TOKEN_INVALID', message: 'Invalid CSRF' } }, 403));
  await expect(oldProtectedMut).rejects.toMatchObject({ status: 403, code: 'CSRF_TOKEN_INVALID' });
  expect(getStoredCsrfToken()).toBe('fresh-tok-2');

  // 4. Subsequent protected mutation transmits fresh-tok-2 with NO extra bootstrap or replay
  await expect(apiClient('/visits', { method: 'POST', body: { id: 'new' } })).resolves.toEqual({
    ok: true,
  });
  expect(dispatchedVisits).toEqual(['old-tok', 'fresh-tok-2']);
  expect(csrfCalls).toBe(2);
  expect(visitCalls).toBe(2);
});
