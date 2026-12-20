import React from 'react';
import { BackHandler } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import OwnerPropertiesScreen from '../../app/owner/properties/index';
import { OwnerWizardWorkspace } from '../components/owner/wizard/OwnerWizardWorkspace';
import { Step6Photos } from '../components/owner/wizard/Step6Photos';
import { ApiError } from '../lib/api-client';
import { apiClient } from '../lib/client';
import { assessSupportedArea } from '../lib/geo-api';
import type { OwnerPropertyDetail } from '../lib/owner-properties-api';
import { clearWizardSessionStore, getWizardSessionState } from '../lib/owner-wizard-session';
import {
  confirmPropertyImage,
  MAX_PROPERTY_IMAGE_BYTES,
  signPropertyImage,
  uploadToCloudinary,
} from '../lib/property-images-api';
import { useAuth } from '../providers/auth-context';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockFocusListeners = new Set<() => void>();
const mockBlurListeners = new Set<() => void>();
let mockFocused = true;

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useNavigation: () => ({
    isFocused: () => mockFocused,
    addListener: (event: string, cb: () => void) => {
      if (event === 'focus') mockFocusListeners.add(cb);
      if (event === 'blur') mockBlurListeners.add(cb);
      return () => {
        mockFocusListeners.delete(cb);
        mockBlurListeners.delete(cb);
      };
    },
    dispatch: jest.fn(),
  }),
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  const React = jest.requireActual('react');
  return {
    SafeAreaView: ({ children, ...props }: Record<string, unknown>) =>
      React.createElement(View, props, children),
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 24, left: 0 }),
  };
});

jest.mock('expo-image', () => {
  const { View } = jest.requireActual('react-native');
  const React = jest.requireActual('react');
  return {
    Image: (props: Record<string, unknown>) => React.createElement(View, props),
  };
});

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('../providers/auth-context', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../lib/client', () => ({
  apiClient: jest.fn(),
}));

let mockMasterDataState: {
  categories: {
    data?: { id: string; name: string }[];
    isLoading: boolean;
    isError: boolean;
    refetch: jest.Mock;
  };
  locations: {
    data?: Record<string, unknown>[];
    isLoading: boolean;
    isError: boolean;
    refetch: jest.Mock;
  };
  amenities: {
    data?: Record<string, unknown>[];
    isLoading: boolean;
    isError: boolean;
    refetch: jest.Mock;
  };
};

jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => mockMasterDataState,
}));

jest.mock('../components/map/pin-placement-map', () => {
  const { View } = jest.requireActual('react-native');
  const React = jest.requireActual('react');
  return {
    PinPlacementMap: () => React.createElement(View, null),
  };
});

jest.mock('../lib/property-images-api', () => {
  const actual = jest.requireActual('../lib/property-images-api');
  return {
    ...actual,
    signPropertyImage: jest.fn(),
    uploadToCloudinary: jest.fn(),
    confirmPropertyImage: jest.fn(),
  };
});

function makeProp(overrides: Partial<OwnerPropertyDetail> = {}): OwnerPropertyDetail {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    owner_id: 'owner-1',
    name: 'Sunrise Residency',
    slug: 'sunrise-residency',
    category_id: '11111111-1111-4111-8111-111111111111',
    description: null,
    gender_policy: 'coed',
    food_policy: 'included',
    visitor_policy: 'allowed_daytime',
    curfew_time: null,
    smoking_policy: 'not_allowed',
    status: 'draft',
    verification_status: 'unverified',
    review_version: 1,
    submitted_at: null,
    reviewed_at: null,
    review_notes: null,
    rejection_reason: null,
    suspension_reason: null,
    published_at: null,
    last_availability_update_at: null,
    view_count: 0,
    created_at: '2026-04-01T00:00:00Z',
    updated_at: '2026-04-01T00:00:00Z',
    location: {
      id: 'loc-1',
      property_id: overrides.id ?? '00000000-0000-4000-8000-000000000001',
      location_id: '22222222-2222-4222-8222-222222222222',
      private_full_address: '12 College Rd',
      public_address_text: 'Kamla Nagar',
      latitude: 28.68,
      longitude: 77.21,
      public_latitude: 28.68,
      public_longitude: 77.21,
      show_exact_location: false,
      landmark: null,
      created_at: '2026-04-01T00:00:00Z',
      updated_at: '2026-04-01T00:00:00Z',
    },
    rooms: [
      {
        id: '00000000-0000-4000-8000-000000000101',
        property_id: overrides.id ?? '00000000-0000-4000-8000-000000000001',
        sharing_type: 'double',
        description: null,
        monthly_rent: 9000,
        security_deposit: 9000,
        additional_charges: null,
        total_beds: 2,
        available_beds: 1,
        is_active: true,
        created_at: '2026-04-01T00:00:00Z',
        updated_at: '2026-04-01T00:00:00Z',
      },
    ],
    images: [
      {
        id: '00000000-0000-4000-8000-000000000301',
        property_id: overrides.id ?? '00000000-0000-4000-8000-000000000001',
        cloudinary_public_id: `dormiostay/properties/${overrides.id ?? '00000000-0000-4000-8000-000000000001'}/00000000000000000000000000000001`,
        url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-1.jpg',
        alt_text: 'Front gate',
        sort_order: 0,
        is_cover: true,
        is_active: true,
      },
    ],
    amenity_ids: [],
    ...overrides,
  };
}

const clients: QueryClient[] = [];

async function renderWithQuery(node: React.ReactElement, existing?: QueryClient) {
  const qc =
    existing ??
    new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
  if (!existing) clients.push(qc);
  const rendered = await render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
  return { qc, ...rendered };
}

beforeEach(() => {
  jest.clearAllMocks();
  clearWizardSessionStore();
  onlineManager.setOnline(true);
  mockFocused = true;
  mockFocusListeners.clear();
  mockBlurListeners.clear();
  mockMasterDataState = {
    categories: {
      data: [{ id: '11111111-1111-4111-8111-111111111111', name: 'PG / Hostel' }],
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    },
    locations: {
      data: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'Delhi',
          slug: 'delhi',
          type: 'city',
          parent_id: null,
          latitude: 28.6139,
          longitude: 77.209,
        },
      ],
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    },
    amenities: { data: [], isLoading: false, isError: false, refetch: jest.fn() },
  };
  jest.mocked(useAuth).mockReturnValue({
    status: 'authenticated',
    sessionGeneration: 1,
    user: { id: 'owner-1', email: 'owner@example.com', role: 'owner', email_verified: true },
    credentialForUser: () => 'bearer-owner-1',
  } as unknown as ReturnType<typeof useAuth>);
});

afterEach(() => {
  while (clients.length > 0) {
    clients.pop()?.clear();
  }
});

describe('T-21M Residual Lifecycle & Recovery Regressions (R1–R11)', () => {
  it('R1/R2: never auto-selects a single newly discovered listing after timeout and handles missing baseline + HTTP 201 unreadable + invalid owner_id', async () => {
    let postMode: 'timeout' | 'invalid_response' | 'wrong_owner' = 'timeout';
    jest.mocked(apiClient).mockImplementation(async (path, opts) => {
      if (path === '/users/me/profile') {
        return {
          account: {
            id: 'owner-1',
            role: 'owner',
            status: 'active',
            email_verified: true,
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One' },
        };
      }
      if (path === '/owner/properties' && opts?.method === 'POST') {
        if (postMode === 'timeout') throw new ApiError('TIMEOUT', 'Timed out', 0);
        if (postMode === 'invalid_response')
          throw new ApiError('INVALID_RESPONSE', 'Unreadable 201', 201);
        return makeProp({ id: '00000000-0000-4000-8000-000000000002', owner_id: 'other-owner' });
      }
      if (path === '/owner/properties') {
        return [makeProp({ id: '00000000-0000-4000-8000-000000000003', name: 'Unrelated New PG' })];
      }
      throw new Error(`Unexpected ${path}`);
    });

    const ui = await renderWithQuery(<OwnerWizardWorkspace />);
    await waitFor(() => expect(ui.getByLabelText('Property name')).toBeTruthy());

    await fireEvent.changeText(ui.getByLabelText('Property name'), 'My Draft PG');
    await fireEvent.press(ui.getByLabelText('Create draft & continue'));
    await waitFor(() => expect(ui.getByLabelText('Reconcile listings')).toBeTruthy());

    // Even with exactly 1 newly discovered listing and no baseline, must NOT auto-navigate
    await fireEvent.press(ui.getByLabelText('Reconcile listings'));
    await waitFor(() => expect(ui.getByLabelText('Open "Unrelated New PG" (Draft)')).toBeTruthy());
    expect(mockReplace).not.toHaveBeenCalled();

    // Explicit owner recovery allows starting fresh
    await fireEvent.press(ui.getByLabelText('My draft was not created — start a new draft'));

    // Unreadable HTTP 201 (INVALID_RESPONSE) triggers createUncertain
    postMode = 'invalid_response';
    await fireEvent.press(ui.getByLabelText('Create draft & continue'));
    await waitFor(() => expect(ui.getByLabelText('Reconcile listings')).toBeTruthy());
    await fireEvent.press(ui.getByLabelText('Reconcile listings'));
    await waitFor(() =>
      expect(ui.getByLabelText('My draft was not created — start a new draft')).toBeTruthy(),
    );
    await fireEvent.press(ui.getByLabelText('My draft was not created — start a new draft'));

    // Invalid successful identity (wrong owner_id) triggers createUncertain
    postMode = 'wrong_owner';
    await fireEvent.press(ui.getByLabelText('Create draft & continue'));
    await waitFor(() => expect(ui.getByLabelText('Reconcile listings')).toBeTruthy());
  });

  it('R1/R2: pending create followed by unmount and remount preserves createUncertain lock', async () => {
    jest.mocked(apiClient).mockImplementation(async (path, opts) => {
      if (path === '/users/me/profile') {
        return {
          account: {
            id: 'owner-1',
            role: 'owner',
            status: 'active',
            email_verified: true,
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One' },
        };
      }
      if (path === '/owner/properties' && opts?.method === 'POST') {
        return new Promise(() => {});
      }
      throw new Error(`Unexpected ${path}`);
    });

    const ui = await renderWithQuery(<OwnerWizardWorkspace />);
    await waitFor(() => expect(ui.getByLabelText('Property name')).toBeTruthy());

    await fireEvent.changeText(ui.getByLabelText('Property name'), 'In-Flight PG');
    await act(async () => {
      fireEvent.press(ui.getByLabelText('Create draft & continue'));
      await Promise.resolve();
    });
    expect(getWizardSessionState('owner-1', 1).createPending).toBe(true);

    // Unmount while pending -> abort after dispatch -> createUncertain lock preserved on remount
    await ui.unmount();
    const remounted = await renderWithQuery(<OwnerWizardWorkspace />);
    await waitFor(() => expect(remounted.getByLabelText('Reconcile listings')).toBeTruthy());
  });

  it('R3: failed room reconciliation preserves roomUncertain lock and entered room inputs', async () => {
    let failRefetch = false;
    const base = makeProp({ images: [] });
    jest.mocked(apiClient).mockImplementation(async (path, opts) => {
      if (path === '/users/me/profile') {
        return {
          account: {
            id: 'owner-1',
            role: 'owner',
            status: 'active',
            email_verified: true,
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One' },
        };
      }
      if (path === '/owner/properties/00000000-0000-4000-8000-000000000001' && !opts?.method) {
        if (failRefetch) throw new ApiError('NETWORK_ERROR', 'Offline refetch', 0);
        return base;
      }
      if (
        path === '/owner/properties/00000000-0000-4000-8000-000000000001/rooms' &&
        opts?.method === 'POST'
      ) {
        throw new ApiError('TIMEOUT', 'Room create timed out', 0);
      }
      throw new Error(`Unexpected ${path}`);
    });

    const ui = await renderWithQuery(
      <OwnerWizardWorkspace propertyId="00000000-0000-4000-8000-000000000001" />,
    );
    await waitFor(() => expect(ui.getByLabelText('Step 3: Rooms & Pricing')).toBeTruthy());
    await fireEvent.press(ui.getByLabelText('Step 3: Rooms & Pricing'));
    await waitFor(() => expect(ui.getByLabelText('Monthly rent (₹)')).toBeTruthy());

    await fireEvent.changeText(ui.getByLabelText('Monthly rent (₹)'), '11500');
    await fireEvent.press(ui.getByLabelText('Add room'));

    await waitFor(() => expect(ui.getByLabelText('Refresh rooms from server')).toBeTruthy());
    expect(ui.getByLabelText('Monthly rent (₹)').props.value).toBe('11500');

    // Failed refetch must NOT clear roomUncertain and keeps the room form mounted
    failRefetch = true;
    await fireEvent.press(ui.getByLabelText('Refresh rooms from server'));
    await waitFor(() => expect(ui.getByText('Offline refetch')).toBeTruthy());
    expect(
      getWizardSessionState('owner-1', 1).roomUncertainByProperty[
        '00000000-0000-4000-8000-000000000001'
      ],
    ).toBeTruthy();
    expect(ui.getByLabelText('Monthly rent (₹)').props.value).toBe('11500');

    // Explicit room reconciliation succeeds once connectivity returns
    failRefetch = false;
    await fireEvent.press(ui.getByLabelText('Refresh rooms from server'));
    await waitFor(() => expect(ui.queryByLabelText('Refresh rooms from server')).toBeNull());
  });

  it('R4: list refusal blocks delayed create cache write and profile success does not restore refused detail', async () => {
    let resolveDelayedCreate: ((p: OwnerPropertyDetail) => void) | null = null;
    jest.mocked(apiClient).mockImplementation(async (path, opts) => {
      if (path === '/users/me/profile') {
        return {
          account: {
            id: 'owner-1',
            role: 'owner',
            status: 'active',
            email_verified: true,
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One' },
        };
      }
      if (path === '/owner/properties' && opts?.method === 'POST') {
        return new Promise<OwnerPropertyDetail>((resolve) => {
          resolveDelayedCreate = resolve;
        });
      }
      if (path === '/owner/properties') {
        throw new ApiError('OWNER_NOT_APPROVED', 'Approval suspended.', 403);
      }
      throw new Error(`Unexpected ${path}`);
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    clients.push(qc);

    const wiz = await renderWithQuery(<OwnerWizardWorkspace />, qc);
    await waitFor(() => expect(wiz.getByLabelText('Property name')).toBeTruthy());
    await fireEvent.changeText(wiz.getByLabelText('Property name'), 'Delayed PG');
    await act(async () => {
      fireEvent.press(wiz.getByLabelText('Create draft & continue'));
      await Promise.resolve();
    });

    // List endpoint returns 403 refusal while create is still pending
    const listUi = await renderWithQuery(<OwnerPropertiesScreen />, qc);
    await waitFor(() => expect(listUi.getByText('Approval suspended.')).toBeTruthy());

    // Delayed create resolves after refusal -> must NOT populate cache or restore UI
    await act(async () => {
      resolveDelayedCreate?.(
        makeProp({ id: '00000000-0000-4000-8000-000000000004', name: 'Delayed PG' }),
      );
    });
    expect(
      qc.getQueryData([
        'owner-properties',
        'owner-1',
        1,
        'detail',
        '00000000-0000-4000-8000-000000000004',
      ]),
    ).toBeUndefined();
    expect(wiz.queryByText(/Step 2 of 7/)).toBeNull();
  });

  it('R5: same-session foreground auth revalidation preserves confirmed draft ID and unsaved input', async () => {
    jest.mocked(apiClient).mockImplementation(async (path, opts) => {
      if (path === '/users/me/profile') {
        return {
          account: {
            id: 'owner-1',
            role: 'owner',
            status: 'active',
            email_verified: true,
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One' },
        };
      }
      if (path === '/owner/properties' && opts?.method === 'POST') {
        return makeProp({
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          name: 'Confirmed PG',
          location: null,
          rooms: [],
          images: [],
        });
      }
      if (path === '/owner/properties/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') {
        return makeProp({
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          name: 'Confirmed PG',
          location: null,
          rooms: [],
          images: [],
        });
      }
      throw new Error(`Unexpected ${path}`);
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    clients.push(qc);
    const ui = await renderWithQuery(<OwnerWizardWorkspace />, qc);
    await waitFor(() => expect(ui.getByLabelText('Property name')).toBeTruthy());

    await fireEvent.changeText(ui.getByLabelText('Property name'), 'Confirmed PG');
    await fireEvent.press(ui.getByLabelText('Create draft & continue'));
    await waitFor(() => expect(ui.getByText(/Step 2 of 7/)).toBeTruthy());

    await fireEvent.changeText(ui.getByLabelText('Private full address'), 'Unsaved Street 99');

    // Transition to status='loading' (same user & sessionGeneration=1)
    jest.mocked(useAuth).mockReturnValue({
      status: 'loading',
      sessionGeneration: 1,
      user: { id: 'owner-1', email: 'owner@example.com', role: 'owner', email_verified: true },
      credentialForUser: () => 'bearer-owner-1',
    } as unknown as ReturnType<typeof useAuth>);
    await ui.rerender(
      <QueryClientProvider client={qc}>
        <OwnerWizardWorkspace />
      </QueryClientProvider>,
    );
    expect(ui.getByText(/Revalidating session/i)).toBeTruthy();

    // Restore authenticated status -> draft ID & unsaved address preserved!
    jest.mocked(useAuth).mockReturnValue({
      status: 'authenticated',
      sessionGeneration: 1,
      user: { id: 'owner-1', email: 'owner@example.com', role: 'owner', email_verified: true },
      credentialForUser: () => 'bearer-owner-1',
    } as unknown as ReturnType<typeof useAuth>);
    await ui.rerender(
      <QueryClientProvider client={qc}>
        <OwnerWizardWorkspace />
      </QueryClientProvider>,
    );
    expect(ui.getByText(/Step 2 of 7/)).toBeTruthy();
    expect(ui.getByLabelText('Private full address').props.value).toBe('Unsaved Street 99');
  });

  it('R6/R7/R8: handles unmount during picker, full capacity before picker return, and confirm_uncertain reconciliation', async () => {
    let resolvePicker: ((val: ImagePicker.ImagePickerResult) => void) | null = null;
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePicker = resolve;
        }),
    );

    // 1. Unmount while picker is open -> stale completion does not sign or upload
    const ui1 = await render(
      <Step6Photos
        property={makeProp({ images: [] })}
        ownerId="owner-1"
        sessionGeneration={1}
        isLiveAuthorized={() => true}
        getBearer={() => 'bearer-owner-1'}
        disabled={false}
        onRefreshPhotos={jest.fn().mockResolvedValue(makeProp({ images: [] }))}
        onAuthRefused={jest.fn()}
        onDirtyChange={jest.fn()}
        onContinue={jest.fn()}
      />,
    );
    await act(async () => {
      fireEvent.press(ui1.getByLabelText(/Select photos/i));
      await Promise.resolve();
    });
    await waitFor(() => expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1));
    await ui1.unmount();
    await act(async () => {
      resolvePicker?.({
        canceled: false,
        assets: [
          {
            uri: 'file:///a.jpg',
            fileName: 'a.jpg',
            mimeType: 'image/jpeg',
            fileSize: 100000,
            width: 1000,
            height: 800,
          },
        ],
      } as ImagePicker.ImagePickerResult);
    });
    expect(signPropertyImage).not.toHaveBeenCalled();

    // 2. Authoritative capacity becomes full (12) before picker returns -> zero sign calls
    const ui2 = await render(
      <Step6Photos
        property={makeProp({
          images: makeProp().images.concat(
            Array.from({ length: 10 }, (_, i) => ({
              ...makeProp().images[0]!,
              id: `extra-${i}`,
              cloudinary_public_id: `dormiostay/properties/00000000-0000-4000-8000-000000000001/${String(i + 10).padStart(32, '0')}`,
            })),
          ),
        })}
        ownerId="owner-1"
        sessionGeneration={1}
        isLiveAuthorized={() => true}
        getBearer={() => 'bearer-owner-1'}
        disabled={false}
        onRefreshPhotos={jest.fn().mockResolvedValue(makeProp())}
        onAuthRefused={jest.fn()}
        onDirtyChange={jest.fn()}
        onContinue={jest.fn()}
      />,
    );
    await act(async () => {
      fireEvent.press(ui2.getByLabelText(/Select photos/i));
      await Promise.resolve();
    });
    await waitFor(() => expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(2));

    // Rerender with 12 persisted images while picker is open
    const fullImages = Array.from({ length: 12 }, (_, i) => ({
      ...makeProp().images[0]!,
      id: `full-${i}`,
      cloudinary_public_id: `dormiostay/properties/00000000-0000-4000-8000-000000000001/${String(i + 30).padStart(32, '0')}`,
    }));
    await ui2.rerender(
      <Step6Photos
        property={makeProp({ images: fullImages })}
        ownerId="owner-1"
        sessionGeneration={1}
        isLiveAuthorized={() => true}
        getBearer={() => 'bearer-owner-1'}
        disabled={false}
        onRefreshPhotos={jest.fn().mockResolvedValue(makeProp({ images: fullImages }))}
        onAuthRefused={jest.fn()}
        onDirtyChange={jest.fn()}
        onContinue={jest.fn()}
      />,
    );
    await act(async () => {
      resolvePicker?.({
        canceled: false,
        assets: [
          {
            uri: 'file:///b.jpg',
            fileName: 'b.jpg',
            mimeType: 'image/jpeg',
            fileSize: 100000,
            width: 1000,
            height: 800,
          },
        ],
      } as ImagePicker.ImagePickerResult);
    });
    expect(signPropertyImage).not.toHaveBeenCalled();
    await ui2.unmount();

    // 3. Lost confirmation response (timeout -> confirm_uncertain) reconciled via fresh detail matching public_id
    clearWizardSessionStore();
    jest.mocked(signPropertyImage).mockResolvedValue({
      cloud_name: 'demo',
      api_key: 'pub',
      timestamp: 1700000000,
      signature: 'sig',
      signature_algorithm: 'sha256',
      upload_url: 'https://api.cloudinary.com/v1_1/demo/image/upload',
      folder: 'dormiostay/properties/00000000-0000-4000-8000-000000000001',
      public_id: '00000000000000000000000000000006',
      allowed_formats: ['jpg', 'png', 'webp'],
      max_file_size: MAX_PROPERTY_IMAGE_BYTES,
      overwrite: false,
      upload_token: 'tok-rec',
      expires_in: 300,
    });
    jest.mocked(uploadToCloudinary).mockResolvedValue({
      public_id:
        'dormiostay/properties/00000000-0000-4000-8000-000000000001/00000000000000000000000000000006',
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-reconciled.jpg',
    });
    jest
      .mocked(confirmPropertyImage)
      .mockRejectedValueOnce(new ApiError('TIMEOUT', 'Confirm lost', 0));

    const refreshedProp = makeProp({
      images: [
        {
          id: 'img-rec',
          property_id: '00000000-0000-4000-8000-000000000001',
          cloudinary_public_id:
            'dormiostay/properties/00000000-0000-4000-8000-000000000001/00000000000000000000000000000006',
          url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-reconciled.jpg',
          alt_text: 'Reconciled',
          sort_order: 0,
          is_cover: true,
          is_active: true,
        },
      ],
    });

    const ui3 = await render(
      <Step6Photos
        property={makeProp({ images: [] })}
        ownerId="owner-1"
        sessionGeneration={1}
        isLiveAuthorized={() => true}
        getBearer={() => 'bearer-owner-1'}
        disabled={false}
        onRefreshPhotos={jest.fn().mockResolvedValue(refreshedProp)}
        onAuthRefused={jest.fn()}
        onDirtyChange={jest.fn()}
        onContinue={jest.fn()}
      />,
    );
    await act(async () => {
      fireEvent.press(ui3.getByLabelText(/Select photos/i));
      await Promise.resolve();
    });
    await act(async () => {
      resolvePicker?.({
        canceled: false,
        assets: [
          {
            uri: 'file:///c.jpg',
            fileName: 'c.jpg',
            mimeType: 'image/jpeg',
            fileSize: 100000,
            width: 1000,
            height: 800,
          },
        ],
      } as ImagePicker.ImagePickerResult);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(ui3.getByLabelText('Refresh listing to verify')).toBeTruthy());
    await fireEvent.press(ui3.getByLabelText('Refresh listing to verify'));
    await waitFor(() => expect(ui3.queryByLabelText('Refresh listing to verify')).toBeNull());
    expect(
      getWizardSessionState('owner-1', 1).photoQueueByProperty[
        '00000000-0000-4000-8000-000000000001'
      ],
    ).toEqual([]);
    await ui3.unmount();
  });

  it('R9/R10/R11: blocks submit when catalogs are empty/errored, warns on unverified boundary, and unregisters BackHandler on blur', async () => {
    const removeSpy = jest.fn();
    const addSpy = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockReturnValue({ remove: removeSpy } as unknown as ReturnType<
        typeof BackHandler.addEventListener
      >);

    mockMasterDataState = {
      categories: { data: [], isLoading: false, isError: true, refetch: jest.fn() },
      locations: { data: [], isLoading: false, isError: false, refetch: jest.fn() },
      amenities: { data: [], isLoading: false, isError: false, refetch: jest.fn() },
    };

    jest.mocked(apiClient).mockImplementation(async (path) => {
      if (path === '/users/me/profile') {
        return {
          account: {
            id: 'owner-1',
            role: 'owner',
            status: 'active',
            email_verified: true,
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One' },
        };
      }
      if (path === '/owner/properties/00000000-0000-4000-8000-000000000001') return makeProp();
      throw new Error(`Unexpected ${path}`);
    });

    const ui = await renderWithQuery(
      <OwnerWizardWorkspace propertyId="00000000-0000-4000-8000-000000000001" />,
    );
    await waitFor(() => expect(ui.getByLabelText('Submit for review')).toBeTruthy());
    expect(ui.getByLabelText('Retry catalog check')).toBeTruthy();
    expect(ui.getByLabelText('Submit for review').props.accessibilityState.disabled).toBe(true);

    // R10 coverage warning
    expect(
      assessSupportedArea({
        latitude: 28.68,
        longitude: 77.21,
        selectedLocation: null,
        activeLocations: [],
      }),
    ).toEqual({
      status: 'unverified_boundary',
      message: expect.stringMatching(/not configured/i),
    });

    // R11 blur unregisters BackHandler
    expect(addSpy).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    await act(async () => {
      for (const cb of mockBlurListeners) cb();
    });
    expect(removeSpy).toHaveBeenCalled();
  });
});
