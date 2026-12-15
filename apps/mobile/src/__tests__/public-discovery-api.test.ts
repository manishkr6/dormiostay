import { ApiError } from '../lib/api-client';

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

import {
  discoveryErrorKind,
  discoveryErrorMessage,
  getPublicHomepage,
  searchPublicProperties,
  searchResultsQueryKey,
} from '../lib/public-discovery-api';

const baseItem = {
  id: 'p1',
  name: 'Hillview PG',
  slug: 'hillview-pg',
  category_id: 'c1',
  category_name: 'PG',
  gender_policy: 'girls',
  verification_status: 'verified',
  published_at: null,
  updated_at: '2026-12-01T00:00:00Z',
  last_availability_update_at: null,
  starting_monthly_rent: 7000,
  matching_available_beds: null,
  total_available_beds: 4,
  sharing_types: ['double'],
  location: null,
  cover_image: null,
  amenities: [],
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
};

describe('native public discovery API', () => {
  beforeEach(() => mockApiClient.mockReset());

  it('requests /properties without a stored credential and with the shared query', async () => {
    mockApiClient.mockResolvedValue({ items: [], total: 0, page: 2, page_size: 12 });
    const controller = new AbortController();
    await searchPublicProperties({ max_rent: 8000, page: 2 }, controller.signal);
    expect(mockApiClient).toHaveBeenCalledWith('/properties?max_rent=8000&sort=relevance&page=2', {
      skipAuth: true,
      signal: controller.signal,
    });
    expect(mockApiClient.mock.calls[0][0]).not.toContain('page_size');
  });

  it('strips fields outside the public projection', async () => {
    mockApiClient.mockResolvedValue({
      items: [
        {
          ...baseItem,
          owner_phone: '+91 99999 99999',
          private_address: '12 Hidden Lane',
          moderation_notes: 'internal',
          matching_available_beds: -3,
        },
      ],
      total: 1,
      page: 1,
      page_size: 12,
    });
    const result = await searchPublicProperties({});
    const item = result.items[0]!;
    expect(item).not.toHaveProperty('owner_phone');
    expect(item).not.toHaveProperty('private_address');
    expect(item).not.toHaveProperty('moderation_notes');
    // An invalid count is unknown, never zero.
    expect(item.matching_available_beds).toBeNull();
  });

  it('accepts a T-26 response carrying the optional applied_bbox confirmation', async () => {
    // Native never sends bbox; a newer API may still add the optional field. The response
    // stays valid and the field is dropped from the public projection (mixed deployments).
    mockApiClient.mockResolvedValue({
      items: [baseItem],
      total: 1,
      page: 1,
      page_size: 12,
      applied_bbox: '88.6,27.3,88.7,27.4',
    });
    const result = await searchPublicProperties({});
    expect(result).toEqual({ items: [baseItem], total: 1, page: 1, page_size: 12 });
    expect(mockApiClient.mock.calls[0][0]).not.toContain('bbox');
    // And an older API's response without it is unchanged.
    mockApiClient.mockResolvedValue({ items: [baseItem], total: 1, page: 1, page_size: 12 });
    await expect(searchPublicProperties({})).resolves.toEqual({
      items: [baseItem],
      total: 1,
      page: 1,
      page_size: 12,
    });
  });

  it('rejects malformed responses instead of reporting zero results', async () => {
    mockApiClient.mockResolvedValue({ items: 'nope', total: 0 });
    const error = await searchPublicProperties({}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(discoveryErrorKind(error)).toBe('invalid');
  });

  it('maps disabled, offline, rejected and server failures to distinct states', () => {
    expect(discoveryErrorKind(new ApiError('NOT_FOUND', 'x', 404))).toBe('disabled');
    expect(discoveryErrorMessage('disabled').title).toBe('Public search is not enabled yet');
    expect(discoveryErrorKind(new ApiError('NETWORK_ERROR', 'x'))).toBe('offline');
    expect(discoveryErrorKind(new ApiError('TIMEOUT', 'x'))).toBe('offline');
    expect(discoveryErrorKind(new ApiError('VALIDATION_ERROR', 'x', 422))).toBe('rejected');
    expect(discoveryErrorKind(new ApiError('SERVER', 'x', 503))).toBe('unavailable');
    expect(discoveryErrorKind(new Error('boom'))).toBe('unavailable');
  });

  it('returns null for a disabled or invalid homepage so the fallback copy is used', async () => {
    mockApiClient.mockRejectedValueOnce(new ApiError('NOT_FOUND', 'x', 404));
    await expect(getPublicHomepage()).resolves.toBeNull();
    mockApiClient.mockResolvedValueOnce({ hero_title: '', budget_threshold: 5 });
    await expect(getPublicHomepage()).resolves.toBeNull();
    mockApiClient.mockResolvedValueOnce({
      hero_title: 'Stays near campus',
      hero_subtitle: 'Browse',
      budget_threshold: 9000,
      sections: [],
    });
    await expect(getPublicHomepage()).resolves.toEqual({
      hero_title: 'Stays near campus',
      hero_subtitle: 'Browse',
      budget_threshold: 9000,
    });
    expect(mockApiClient).toHaveBeenLastCalledWith('/homepage', { skipAuth: true });
    mockApiClient.mockRejectedValueOnce(new ApiError('SERVER', 'x', 500));
    await expect(getPublicHomepage()).rejects.toBeInstanceOf(ApiError);
  });

  it('keys result lists by filters only, so pages never cross filter sets', () => {
    expect(searchResultsQueryKey({ max_rent: 8000, page: 3 })).toEqual(
      searchResultsQueryKey({ max_rent: 8000 }),
    );
    expect(searchResultsQueryKey({ max_rent: 8000 })).not.toEqual(
      searchResultsQueryKey({ max_rent: 9000 }),
    );
  });
});
