// T-27M native detail API: validated projection, error classification and durable denial (C4).
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

import { ApiError } from '../lib/api-client';
import {
  getNativePropertyDetail,
  propertyDetailErrorKind,
  propertyDetailQueryKey,
  useNativePropertyDetail,
  useSettledViewerKey,
} from '../lib/property-detail-api';

const CAMPUS = '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd';
const OTHER_CAMPUS = '0f6c3a52-9d0e-4b0f-8f61-3a1d2c4b5e6f';

export function detail(extra: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    name: 'Hilltop Residency',
    slug: 'hilltop-residency',
    category_id: 'c1',
    category_name: 'PG',
    description: 'Quiet rooms near campus.',
    gender_policy: 'girls',
    food_policy: 'included',
    visitor_policy: 'allowed_daytime',
    curfew_time: '22:00:00',
    smoking_policy: 'not_allowed',
    verification_status: 'verified',
    published_at: '2026-11-01T00:00:00Z',
    last_availability_update_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
    location: null,
    rooms: [],
    images: [],
    amenities: [],
    ...extra,
  };
}

const notFound = () => new ApiError('PROPERTY_NOT_FOUND', 'Property not found.', 404);
const offline = () => new ApiError('NETWORK_ERROR', 'offline', 0);

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}
const clients: QueryClient[] = [];
const newClient = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return client;
};

beforeEach(() => mockApiClient.mockReset());
// The hook sets its own 5-minute gcTime; clearing destroys the queries and their GC timers.
afterEach(() => clients.splice(0).forEach((client) => client.clear()));

describe('getNativePropertyDetail', () => {
  it('requests only the public projection, without credentials or a preview', async () => {
    mockApiClient.mockResolvedValue(detail());
    await getNativePropertyDetail('hilltop-residency', CAMPUS);
    const [path, options] = mockApiClient.mock.calls[0] as [string, { skipAuth?: boolean }];
    expect(path).toBe(`/properties/hilltop-residency?institution_id=${CAMPUS}`);
    expect(path).not.toContain('preview');
    expect(options.skipAuth).toBe(true);
  });

  it('strips unknown fields and keeps only the validated projection', async () => {
    mockApiClient.mockResolvedValue(
      detail({ owner_id: 'u9', private_notes: 'x', rooms: [], internal: { a: 1 } }),
    );
    const result = (await getNativePropertyDetail('hilltop-residency', null)) as Record<
      string,
      unknown
    >;
    expect(result.owner_id).toBeUndefined();
    expect(result.private_notes).toBeUndefined();
    expect(result.internal).toBeUndefined();
  });

  it('rejects a preview projection, a mismatched slug and malformed coordinates', async () => {
    for (const body of [
      detail({ is_preview: true }),
      detail({ slug: 'another-stay' }),
      detail({
        location: {
          location_id: 'l1',
          public_address_text: 'Tadong',
          public_latitude: 120,
          public_longitude: 88.6,
          landmark: null,
        },
      }),
    ]) {
      mockApiClient.mockResolvedValueOnce(body);
      await expect(getNativePropertyDetail('hilltop-residency', null)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    }
  });

  it('answers a malformed slug as not found without calling the API', async () => {
    await expect(getNativePropertyDetail('../admin', null)).rejects.toMatchObject({
      code: 'PROPERTY_NOT_FOUND',
      status: 404,
    });
    expect(mockApiClient).not.toHaveBeenCalled();
  });
});

describe('propertyDetailErrorKind', () => {
  it.each([
    ['PROPERTY_NOT_FOUND 404', 'not-found', notFound()],
    ['bare 404', 'unavailable', new ApiError('NOT_FOUND', 'Not Found', 404)],
    ['network failure', 'offline', offline()],
    ['timeout', 'offline', new ApiError('TIMEOUT', 'slow', 0)],
    ['unknown campus', 'invalid-institution', new ApiError('INVALID_INSTITUTION', 'bad', 422)],
    [
      'campus field error',
      'invalid-institution',
      new ApiError('VALIDATION_ERROR', 'bad', 422, { institution_id: 'bad' }),
    ],
    ['server error', 'server', new ApiError('INTERNAL', 'boom', 500)],
    ['unexpected error', 'server', new Error('unexpected')],
  ])('classifies a %s as %s', (_label, kind, error) => {
    expect(propertyDetailErrorKind(error)).toBe(kind);
  });

  it('keys queries by listing, campus, no preview and the viewer', () => {
    expect(propertyDetailQueryKey('hilltop-residency', 'not-a-uuid', 'guest')).toEqual([
      'public',
      'property-detail',
      'hilltop-residency',
      null,
      false,
      'guest',
    ]);
  });
});

describe('durable denial', () => {
  const slug = 'hilltop-residency';

  it('keeps a listing denied through later failures until a fresh success', async () => {
    const client = newClient();
    mockApiClient.mockResolvedValueOnce(detail());
    const { result } = await renderHook(() => useNativePropertyDetail(slug, null, 'guest'), {
      wrapper: wrapperFor(client),
    });
    await waitFor(() => expect(result.current.visibleData?.name).toBe('Hilltop Residency'));
    expect(result.current.fresh).toBe(true);

    mockApiClient.mockRejectedValueOnce(notFound());
    await act(async () => {
      await result.current.refetch();
    });
    expect(result.current.denied).toBe(true);
    expect(result.current.visibleData).toBeUndefined();

    for (const failure of [offline(), new ApiError('INTERNAL', 'boom', 500)]) {
      mockApiClient.mockRejectedValueOnce(failure);
      await act(async () => {
        await result.current.refetch();
      });
      // The retained copy from before the denial is never shown again.
      await waitFor(() => expect(result.current.error).toBe(failure));
      expect(result.current.visibleData).toBeUndefined();
      expect(result.current.fresh).toBe(false);
    }

    mockApiClient.mockResolvedValueOnce(detail({ name: 'Hilltop Residency (relisted)' }));
    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() =>
      expect(result.current.visibleData?.name).toBe('Hilltop Residency (relisted)'),
    );
    expect(result.current.denied).toBe(false);
  });

  it('denies every mounted consumer and campus, and ignores a late pre-denial response', async () => {
    const client = newClient();
    let releaseLate!: (value: unknown) => void;
    mockApiClient.mockImplementation(async (path: string) => {
      if (path.includes(OTHER_CAMPUS)) {
        return new Promise((resolve) => {
          releaseLate = resolve;
        });
      }
      throw notFound();
    });
    const late = await renderHook(() => useNativePropertyDetail(slug, OTHER_CAMPUS, 'guest'), {
      wrapper: wrapperFor(client),
    });
    const denied = await renderHook(() => useNativePropertyDetail(slug, CAMPUS, 'guest'), {
      wrapper: wrapperFor(client),
    });
    await waitFor(() => expect(denied.result.current.denied).toBe(true));

    // The other campus's request started before the denial; its success must not show.
    await act(async () => {
      releaseLate(detail());
    });
    await waitFor(() => expect(late.result.current.isFetching).toBe(false));
    expect(late.result.current.visibleData).toBeUndefined();
    expect(late.result.current.denied).toBe(true);
  });

  it('never reuses data across viewers through placeholder data', async () => {
    const client = newClient();
    mockApiClient.mockResolvedValueOnce(detail());
    let viewer = 'guest';
    const { result, rerender } = await renderHook(
      () => useNativePropertyDetail(slug, null, viewer),
      { wrapper: wrapperFor(client) },
    );
    await waitFor(() => expect(result.current.visibleData).toBeDefined());
    mockApiClient.mockImplementation(() => new Promise(() => undefined));
    viewer = JSON.stringify(['user', 'u1', 'tenant', 1]);
    await rerender({});
    expect(result.current.visibleData).toBeUndefined();
  });

  it('keeps the listing visible as placeholder while another campus loads (not fresh)', async () => {
    const client = newClient();
    mockApiClient.mockResolvedValueOnce(detail());
    let campus: string | null = null;
    const { result, rerender } = await renderHook(
      () => useNativePropertyDetail(slug, campus, 'guest'),
      { wrapper: wrapperFor(client) },
    );
    await waitFor(() => expect(result.current.fresh).toBe(true));
    mockApiClient.mockImplementation(() => new Promise(() => undefined));
    campus = CAMPUS;
    await rerender({});
    expect(result.current.visibleData).toBeDefined();
    expect(result.current.isPlaceholderData).toBe(true);
    expect(result.current.fresh).toBe(false);
  });

  it('does not request anything while disabled', async () => {
    const client = newClient();
    await renderHook(() => useNativePropertyDetail(slug, null, 'guest', { enabled: false }), {
      wrapper: wrapperFor(client),
    });
    expect(mockApiClient).not.toHaveBeenCalled();
  });
});

describe('useSettledViewerKey', () => {
  type Auth = Parameters<typeof useSettledViewerKey>[0];
  it('waits for the first settled context and keeps it while revalidating', async () => {
    let auth: Auth = { status: 'loading', user: null, sessionGeneration: 0 };
    const { result, rerender } = await renderHook(() => useSettledViewerKey(auth));
    expect(result.current).toBeNull();

    auth = { status: 'authenticated', user: { id: 'u1', role: 'tenant' }, sessionGeneration: 1 };
    await rerender({});
    const signedIn = result.current;
    expect(signedIn).toBe(JSON.stringify(['user', 'u1', 'tenant', 1]));

    auth = { ...auth, status: 'loading' };
    await rerender({});
    expect(result.current).toBe(signedIn);

    // Account switch, role change and logout each produce a different key.
    auth = { status: 'authenticated', user: { id: 'u2', role: 'tenant' }, sessionGeneration: 2 };
    await rerender({});
    expect(result.current).not.toBe(signedIn);
    auth = { status: 'authenticated', user: { id: 'u2', role: 'owner' }, sessionGeneration: 2 };
    await rerender({});
    expect(result.current).toBe(JSON.stringify(['user', 'u2', 'owner', 2]));
    auth = { status: 'guest', user: null, sessionGeneration: 3 };
    await rerender({});
    expect(result.current).toBe('guest');
  });
});
