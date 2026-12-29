export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields: Record<string, string> = {},
    public readonly requestId?: string,
    public readonly retryAfter?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The server gave no real answer: offline, a timeout, too many requests or a server fault. */
export function isTransientError(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500)
  );
}

const listeners = new Set<() => void>();
let slowRequests = 0;
export const requestActivity = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: () => slowRequests > 0,
};
function notifySlow(delta: number) {
  slowRequests += delta;
  listeners.forEach((listener) => listener());
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function apiPath(path: string) {
  // Accept only relative API resources. Never send cookies/CSRF tokens to arbitrary URLs.
  if (!path.startsWith('/') || path.startsWith('//') || /[\\#\s]/.test(path))
    throw new Error('Use an API resource path such as /properties.');
  const url = new URL(`/api/v1${path}`, 'https://same-origin.invalid');
  if (
    !url.pathname.startsWith('/api/v1/') ||
    path
      .split('?')[0]
      ?.split('/')
      .some((part) => {
        try {
          return (
            /[.\\/]/.test(decodeURIComponent(part)) &&
            (decodeURIComponent(part).includes('..') || /[\\/]/.test(decodeURIComponent(part)))
          );
        } catch {
          return true;
        }
      })
  )
    throw new Error('Invalid API resource path.');
  if (path.startsWith('/api/')) throw new Error('API paths are already prefixed with /api/v1.');
  return `${url.pathname}${url.search}`;
}

export type ApiOptions = Omit<RequestInit, 'credentials' | 'body' | 'method' | 'redirect'> & {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  timeoutMs?: number;
};

async function request<T>(path: string, options: ApiOptions = {}, csrf = true): Promise<T> {
  const url = apiPath(path);
  const { body, timeoutMs = 65_000, signal, method = 'GET', ...init } = options;
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted) onAbort();
  let timedOut = false;
  let slow = false;
  const wakeTimer = setTimeout(() => {
    slow = true;
    notifySlow(1);
  }, 4000);
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json');
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    let requestCsrfGeneration = csrfGeneration;
    if (csrf && method !== 'GET') {
      const acquired =
        storedCsrfToken !== null
          ? { token: storedCsrfToken, generation: csrfGeneration }
          : await bootstrapCsrfWithGeneration(controller.signal);
      if (controller.signal.aborted) {
        throw controller.signal.reason ?? new DOMException('Aborted', 'AbortError');
      }
      if (acquired.generation !== csrfGeneration) {
        throw new ApiError(
          0,
          'CSRF_STALE',
          'Authentication context changed before sending the request. Please try again.',
        );
      }
      requestCsrfGeneration = acquired.generation;
      headers.set('X-CSRF-Token', acquired.token);
    }
    const response = await fetch(url, {
      ...init,
      method,
      headers,
      credentials: 'include',
      redirect: 'error',
      signal: controller.signal,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const parsedUrl = new URL(url, 'https://same-origin.invalid');
    const isAuthTransition =
      parsedUrl.pathname === '/api/v1/auth/login' ||
      parsedUrl.pathname === '/api/v1/auth/admin/login' ||
      parsedUrl.pathname === '/api/v1/auth/logout' ||
      parsedUrl.pathname === '/api/v1/auth/reset-password' ||
      parsedUrl.pathname === '/api/v1/auth/admin/mfa/enable' ||
      parsedUrl.pathname === '/api/v1/auth/admin/mfa/verify' ||
      parsedUrl.pathname === '/api/v1/auth/admin/mfa/recovery-codes/regenerate';
    if (response.ok && isAuthTransition) {
      clearCsrfToken();
    }
    if (response.status === 204) return undefined as T;
    let data: unknown;
    try {
      data = await response.json();
    } catch (error) {
      // Aborting a body download is cancellation, not malformed server JSON.
      // The outer handler still converts our own deadline into TIMEOUT.
      if (controller.signal.aborted) throw error;
      throw new ApiError(
        response.status,
        'INVALID_RESPONSE',
        'We could not read the server response. Please try again.',
      );
    }
    if (!response.ok) {
      const error = isRecord(data) && isRecord(data.error) ? data.error : undefined;
      if (error && typeof error.code === 'string' && typeof error.message === 'string') {
        if (
          response.status === 403 &&
          error.code.startsWith('CSRF_TOKEN_') &&
          requestCsrfGeneration === csrfGeneration
        ) {
          clearCsrfToken();
        }
        const fields = isRecord(error.fields)
          ? Object.fromEntries(
              Object.entries(error.fields).filter(
                (entry): entry is [string, string] => typeof entry[1] === 'string',
              ),
            )
          : {};
        throw new ApiError(
          response.status,
          error.code,
          error.message,
          fields,
          typeof error.request_id === 'string' ? error.request_id : undefined,
          response.headers.get('Retry-After') ?? undefined,
        );
      }
      throw new ApiError(
        response.status,
        'HTTP_ERROR',
        'The request could not be completed. Please try again.',
      );
    }
    return data as T;
  } catch (error) {
    if (timedOut)
      throw new ApiError(
        0,
        'TIMEOUT',
        'The server is taking longer than expected. Please try again.',
      );
    if (controller.signal.aborted) throw error;
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Unable to connect. Check your connection and try again.',
    );
  } finally {
    clearTimeout(wakeTimer);
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
    if (slow) notifySlow(-1);
  }
}
interface BootstrapResult {
  token: string;
  generation: number;
}

interface InflightBootstrap {
  generation: number;
  controller: AbortController;
  waiters: number;
  detached: boolean;
  promise: Promise<BootstrapResult>;
}

let storedCsrfToken: string | null = null;
let csrfGeneration = 0;
let inflightBootstrap: InflightBootstrap | null = null;

export function getStoredCsrfToken(): string | null {
  return storedCsrfToken;
}

export function setStoredCsrfToken(token: string | null): void {
  storedCsrfToken = token;
  csrfGeneration += 1;
  if (inflightBootstrap) {
    inflightBootstrap.detached = true;
    inflightBootstrap.controller.abort();
    inflightBootstrap = null;
  }
}

export function clearCsrfToken(): void {
  storedCsrfToken = null;
  csrfGeneration += 1;
  if (inflightBootstrap) {
    inflightBootstrap.detached = true;
    inflightBootstrap.controller.abort();
    inflightBootstrap = null;
  }
}

function awaitWithSignal(entry: InflightBootstrap, signal?: AbortSignal): Promise<BootstrapResult> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  }
  entry.waiters += 1;
  return new Promise<BootstrapResult>((resolve, reject) => {
    let settled = false;
    const releaseWaiter = () => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      entry.waiters = Math.max(0, entry.waiters - 1);
      if (entry.waiters === 0) {
        entry.detached = true;
        entry.controller.abort();
        if (inflightBootstrap === entry) {
          inflightBootstrap = null;
        }
      }
    };
    const onAbort = () => {
      releaseWaiter();
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        entry.waiters = Math.max(0, entry.waiters - 1);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        entry.waiters = Math.max(0, entry.waiters - 1);
        reject(error);
      },
    );
  });
}

function isBootstrapEntryActive(entry: InflightBootstrap, generation: number): boolean {
  return (
    inflightBootstrap === entry &&
    csrfGeneration === generation &&
    !entry.detached &&
    !entry.controller.signal.aborted
  );
}

async function bootstrapCsrfWithGeneration(signal?: AbortSignal): Promise<BootstrapResult> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  }
  if (!inflightBootstrap) {
    const myGeneration = csrfGeneration;
    const bootstrapController = new AbortController();
    const entry: InflightBootstrap = {
      generation: myGeneration,
      controller: bootstrapController,
      waiters: 0,
      detached: false,
      promise: Promise.resolve({ token: '', generation: myGeneration }),
    };
    entry.promise = (async () => {
      const token = await request<unknown>(
        '/auth/csrf',
        { timeoutMs: 65_000, signal: bootstrapController.signal },
        false,
      );
      if (!isRecord(token) || typeof token.token !== 'string' || !token.token) {
        throw new ApiError(0, 'CSRF_UNAVAILABLE', 'Please refresh the page and try again.');
      }
      if (!isBootstrapEntryActive(entry, myGeneration)) {
        throw new ApiError(
          0,
          'CSRF_STALE',
          'Authentication context changed during CSRF bootstrap.',
        );
      }
      storedCsrfToken = token.token;
      return { token: token.token, generation: myGeneration };
    })().finally(() => {
      if (inflightBootstrap === entry) {
        inflightBootstrap = null;
      }
    });
    inflightBootstrap = entry;
  }
  return awaitWithSignal(inflightBootstrap, signal);
}

export async function bootstrapCsrf(signal?: AbortSignal): Promise<string> {
  const result = await bootstrapCsrfWithGeneration(signal);
  return result.token;
}

export const apiClient = request;
