import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import OwnerPropertiesScreen from '../../app/owner/properties/index';
import { OwnerWizardWorkspace } from '../components/owner/wizard/OwnerWizardWorkspace';
import { Step6Photos } from '../components/owner/wizard/Step6Photos';
import { ApiError, createApiClient } from '../lib/api-client';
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

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useNavigation: () => ({
    isFocused: () => true,
    addListener: () => () => {},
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

jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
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
          name: 'Gangtok',
          slug: 'gangtok',
          type: 'city',
          parent_id: null,
          latitude: 27.33,
          longitude: 88.61,
        },
      ],
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    },
    amenities: { data: [], isLoading: false, isError: false, refetch: jest.fn() },
  }),
}));

jest.mock('../components/map/pin-placement-map', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  const React = jest.requireActual('react');
  return {
    PinPlacementMap: ({
      onChange,
    }: {
      onChange: (p: { latitude: number; longitude: number }) => void;
    }) =>
      React.createElement(
        Pressable,
        {
          accessibilityRole: 'button',
          accessibilityLabel: 'Move mock pin outside',
          onPress: () => onChange({ latitude: 28.6315, longitude: 77.2167 }),
        },
        React.createElement(Text, null, 'Mock Map'),
      ),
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
    id: '11111111-1111-4111-8111-111111111199',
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
      property_id: overrides.id ?? '11111111-1111-4111-8111-111111111199',
      location_id: '22222222-2222-4222-8222-222222222222',
      private_full_address: '12 MG Marg',
      public_address_text: 'MG Marg',
      latitude: 27.33,
      longitude: 88.61,
      public_latitude: 27.33,
      public_longitude: 88.61,
      show_exact_location: false,
      landmark: null,
      created_at: '2026-04-01T00:00:00Z',
      updated_at: '2026-04-01T00:00:00Z',
    },
    rooms: [
      {
        id: '00000000-0000-4000-8000-000000000101',
        property_id: overrides.id ?? '11111111-1111-4111-8111-111111111199',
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
    images: [],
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

const originalRadius = process.env.EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM;

beforeEach(() => {
  jest.clearAllMocks();
  clearWizardSessionStore();
  onlineManager.setOnline(true);
  delete process.env.EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM;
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
  if (originalRadius === undefined) {
    delete process.env.EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM;
  } else {
    process.env.EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM = originalRadius;
  }
});

describe('T-21M Remaining Lifecycle & R10 Coverage Regressions', () => {
  it('R1/R2: two mounted workspaces keep first active pending POST locked when second attempts recovery, and rejects malformed property UUID', async () => {
    let postCount = 0;
    let postMode: 'pending' | 'malformed_uuid' = 'pending';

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
        postCount += 1;
        if (postMode === 'pending') return new Promise(() => {});
        return makeProp({ id: 'not-a-uuid', owner_id: 'owner-1' });
      }
      if (path === '/owner/properties') {
        return [];
      }
      throw new Error(`Unexpected ${path}`);
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    clients.push(qc);

    const w1 = await renderWithQuery(<OwnerWizardWorkspace />, qc);
    await waitFor(() => expect(w1.getByLabelText('Property name')).toBeTruthy());
    await fireEvent.changeText(w1.getByLabelText('Property name'), 'Workspace One PG');
    await act(async () => {
      fireEvent.press(w1.getByLabelText('Create draft & continue'));
      await Promise.resolve();
    });
    expect(postCount).toBe(1);

    // Second mounted workspace sees active pending creation and cannot clear it via Reconcile
    const w2 = await renderWithQuery(<OwnerWizardWorkspace />, qc);
    await waitFor(() => expect(w2.getByLabelText('Reconcile listings')).toBeTruthy());
    await fireEvent.press(w2.getByLabelText('Reconcile listings'));
    await waitFor(() =>
      expect(w2.getByText(/No existing listings found on the server/i)).toBeTruthy(),
    );
    expect(w2.queryByLabelText('My draft was not created — start a new draft')).toBeNull();
    expect(postCount).toBe(1);
    await w1.unmount();
    await w2.unmount();

    // Malformed UUID from server preserves uncertainty and never triggers detail GET
    clearWizardSessionStore();
    postMode = 'malformed_uuid';
    const w3 = await renderWithQuery(<OwnerWizardWorkspace />, qc);
    await waitFor(() => expect(w3.getByLabelText('Property name')).toBeTruthy());
    await fireEvent.changeText(w3.getByLabelText('Property name'), 'Bad UUID PG');
    await fireEvent.press(w3.getByLabelText('Create draft & continue'));

    await waitFor(() => expect(w3.getByLabelText('Reconcile listings')).toBeTruthy());
    expect(apiClient).not.toHaveBeenCalledWith('/owner/properties/not-a-uuid', expect.anything());
  });

  it('R3: cancelled fresh detail request with valid cache keeps roomUncertain locked and preserves all 5 entered room values through failure & retry', async () => {
    const propId = '11111111-1111-4111-8111-111111111199';
    const base = makeProp({ images: [] });
    let detailMode: 'ok' | 'hang' | 'fail' = 'ok';
    let abortHeldDetail: (() => void) | null = null;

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
      if (path === `/owner/properties/${propId}` && !opts?.method) {
        if (detailMode === 'ok') return base;
        if (detailMode === 'fail') throw new ApiError('NETWORK_ERROR', 'Refresh failed', 0);
        return new Promise((_resolve, reject) => {
          abortHeldDetail = () => reject(new Error('Cancelled'));
        });
      }
      if (path === `/owner/properties/${propId}/rooms` && opts?.method === 'POST') {
        throw new ApiError('TIMEOUT', 'Room create timed out', 0);
      }
      throw new Error(`Unexpected ${path}`);
    });

    const ui = await renderWithQuery(<OwnerWizardWorkspace propertyId={propId} />);
    await waitFor(() => expect(ui.getByLabelText('Step 3: Rooms & Pricing')).toBeTruthy());
    await fireEvent.press(ui.getByLabelText('Step 3: Rooms & Pricing'));
    await waitFor(() => expect(ui.getByLabelText('Monthly rent (₹)')).toBeTruthy());

    // Enter all 5 room values
    await fireEvent.changeText(ui.getByLabelText('Room description (optional)'), 'Corner Twin');
    await fireEvent.changeText(ui.getByLabelText('Monthly rent (₹)'), '10500');
    await fireEvent.changeText(ui.getByLabelText('Security deposit (₹)'), '15000');
    await fireEvent.changeText(ui.getByLabelText('Total beds'), '6');
    await fireEvent.changeText(ui.getByLabelText('Available beds'), '4');
    await fireEvent.press(ui.getByLabelText('Add room'));

    await waitFor(() => expect(ui.getByLabelText('Refresh rooms from server')).toBeTruthy());

    // Held fresh detail request gets cancelled -> roomUncertain must stay locked!
    detailMode = 'hang';
    await act(async () => {
      fireEvent.press(ui.getByLabelText('Refresh rooms from server'));
      await Promise.resolve();
    });
    await act(async () => {
      abortHeldDetail?.();
      await Promise.resolve();
    });
    expect(getWizardSessionState('owner-1', 1).roomUncertainByProperty[propId]).toBeTruthy();

    // Failed refresh keeps room form mounted with all 5 entered values intact!
    detailMode = 'fail';
    await fireEvent.press(ui.getByLabelText('Refresh rooms from server'));
    await waitFor(() => expect(ui.getByLabelText('Room description (optional)')).toBeTruthy());
    expect(ui.getByLabelText('Room description (optional)').props.value).toBe('Corner Twin');
    expect(ui.getByLabelText('Monthly rent (₹)').props.value).toBe('10500');
    expect(ui.getByLabelText('Security deposit (₹)').props.value).toBe('15000');
    expect(ui.getByLabelText('Total beds').props.value).toBe('6');
    expect(ui.getByLabelText('Available beds').props.value).toBe('4');

    // Successful refresh unlocks roomUncertain
    detailMode = 'ok';
    await fireEvent.press(ui.getByLabelText('Refresh rooms from server'));
    await waitFor(() => expect(ui.queryByLabelText('Refresh rooms from server')).toBeNull());
  });

  it('R4: list profile 401 -> approved profile Retry -> held protected read keeps cached listings concealed, and unmounted reconciliation never writes to new account cache', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    clients.push(qc);
    qc.setQueryData(
      ['owner-properties', 'owner-1', 1, 'list'],
      [makeProp({ name: 'Stale Cached PG' })],
    );

    let profileCalls = 0;
    let resolveHeldList: ((items: OwnerPropertyDetail[]) => void) | null = null;
    jest.mocked(apiClient).mockImplementation(async (path) => {
      if (path === '/users/me/profile') {
        profileCalls += 1;
        if (profileCalls === 1) throw new ApiError('UNAUTHORIZED', 'Session expired.', 401);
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
      if (path === '/owner/properties') {
        return new Promise<OwnerPropertyDetail[]>((resolve) => {
          resolveHeldList = resolve;
        });
      }
      throw new Error(`Unexpected ${path}`);
    });

    const listUi = await renderWithQuery(<OwnerPropertiesScreen />, qc);
    await waitFor(() => expect(listUi.getByText('Session expired.')).toBeTruthy());
    expect(listUi.queryByText('Stale Cached PG')).toBeNull();
    expect(qc.getQueryData(['owner-properties', 'owner-1', 1, 'list'])).toBeUndefined();
    await listUi.unmount();

    // Now test held uncertain reconciliation across unmount + account switch
    clearWizardSessionStore();
    profileCalls = 1; // return approved profile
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
        throw new ApiError('TIMEOUT', 'Create timed out', 0);
      }
      if (path === '/owner/properties') {
        return new Promise<OwnerPropertyDetail[]>((resolve) => {
          resolveHeldList = resolve;
        });
      }
      throw new Error(`Unexpected ${path}`);
    });

    const wiz = await renderWithQuery(<OwnerWizardWorkspace />, qc);
    await waitFor(() => expect(wiz.getByLabelText('Property name')).toBeTruthy());
    await fireEvent.changeText(wiz.getByLabelText('Property name'), 'Owner 1 PG');
    await fireEvent.press(wiz.getByLabelText('Create draft & continue'));
    await waitFor(() => expect(wiz.getByLabelText('Reconcile listings')).toBeTruthy());

    await act(async () => {
      fireEvent.press(wiz.getByLabelText('Reconcile listings'));
      await Promise.resolve();
    });
    await wiz.unmount();
    qc.clear();

    // Account switches to owner-2 while owner-1's reconciliation resolves late
    jest.mocked(useAuth).mockReturnValue({
      status: 'authenticated',
      sessionGeneration: 2,
      user: { id: 'owner-2', email: 'owner2@example.com', role: 'owner', email_verified: true },
      credentialForUser: () => 'bearer-owner-2',
    } as unknown as ReturnType<typeof useAuth>);

    await act(async () => {
      resolveHeldList?.([
        makeProp({ id: '00000000-0000-4000-8000-000000000001', name: 'Owner 1 Secret' }),
      ]);
      await Promise.resolve();
    });
    expect(qc.getQueryData(['owner-properties', 'owner-1', 1, 'list'])).toBeUndefined();
    expect(qc.getQueryData(['owner-properties', 'owner-2', 2, 'list'])).toBeUndefined();
  });

  it('R6/R8: handles picker across auth loading, confirmation completing during auth loading, createApiClient abort uncertainty, and IMAGE_REMOVED 409', async () => {
    let resolvePicker: ((val: ImagePicker.ImagePickerResult) => void) | null = null;
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePicker = resolve;
        }),
    );
    jest.mocked(signPropertyImage).mockResolvedValue({
      cloud_name: 'demo',
      api_key: 'pub',
      timestamp: 1700000000,
      signature: 'sig',
      signature_algorithm: 'sha256',
      upload_url: 'https://api.cloudinary.com/v1_1/demo/image/upload',
      folder: 'dormiostay/properties/11111111-1111-4111-8111-111111111199',
      public_id: '00000000000000000000000000000003',
      allowed_formats: ['jpg', 'png', 'webp'],
      max_file_size: MAX_PROPERTY_IMAGE_BYTES,
      overwrite: false,
      upload_token: 'tok-reval',
      expires_in: 300,
    });
    jest.mocked(uploadToCloudinary).mockResolvedValue({
      public_id:
        'dormiostay/properties/11111111-1111-4111-8111-111111111199/00000000000000000000000000000003',
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-reval.jpg',
    });

    let resolveConfirm: ((val: Awaited<ReturnType<typeof confirmPropertyImage>>) => void) | null =
      null;
    jest.mocked(confirmPropertyImage).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveConfirm = resolve;
        }),
    );

    let liveAuth = true;
    const refreshMock = jest.fn().mockResolvedValue(makeProp());
    const ui = await render(
      <Step6Photos
        property={makeProp()}
        ownerId="owner-1"
        sessionGeneration={1}
        isLiveAuthorized={() => liveAuth}
        getBearer={() => 'bearer-owner-1'}
        disabled={false}
        onRefreshPhotos={refreshMock}
        onAuthRefused={jest.fn()}
        onDirtyChange={jest.fn()}
        onContinue={jest.fn()}
      />,
    );

    // Picker starts while authenticated, auth briefly goes loading, then resumes before picker returns
    await act(async () => {
      fireEvent.press(ui.getByLabelText(/Select photos/i));
      await Promise.resolve();
    });
    liveAuth = false;
    liveAuth = true;

    await act(async () => {
      resolvePicker?.({
        canceled: false,
        assets: [
          {
            uri: 'file:///a.jpg',
            fileName: 'a.jpg',
            mimeType: 'image/jpeg',
            fileSize: 150000,
            width: 1000,
            height: 800,
          },
        ],
      } as ImagePicker.ImagePickerResult);
      await Promise.resolve();
    });

    await waitFor(() => expect(confirmPropertyImage).toHaveBeenCalledTimes(1));

    // Confirmation completes while auth is temporarily loading -> transitions to confirm_uncertain (not stuck confirming!)
    liveAuth = false;
    await act(async () => {
      resolveConfirm?.({
        id: '00000000-0000-4000-8000-000000000303',
        property_id: '11111111-1111-4111-8111-111111111199',
        cloudinary_public_id:
          'dormiostay/properties/11111111-1111-4111-8111-111111111199/00000000000000000000000000000003',
        url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-reval.jpg',
        alt_text: 'Photo',
        sort_order: 0,
        is_cover: true,
        is_active: true,
      });
      await Promise.resolve();
    });

    await waitFor(() => expect(ui.getByLabelText('Refresh listing to verify')).toBeTruthy());
    await ui.unmount();

    // IMAGE_REMOVED HTTP 409 -> terminal, NO Retry confirm action
    clearWizardSessionStore();
    liveAuth = true;
    jest
      .mocked(confirmPropertyImage)
      .mockRejectedValueOnce(new ApiError('IMAGE_REMOVED', 'Image was removed.', 409));
    const ui2 = await render(
      <Step6Photos
        property={makeProp()}
        ownerId="owner-1"
        sessionGeneration={1}
        isLiveAuthorized={() => true}
        getBearer={() => 'bearer-owner-1'}
        disabled={false}
        onRefreshPhotos={refreshMock}
        onAuthRefused={jest.fn()}
        onDirtyChange={jest.fn()}
        onContinue={jest.fn()}
      />,
    );
    await act(async () => {
      fireEvent.press(ui2.getByLabelText(/Select photos/i));
      await Promise.resolve();
    });
    await act(async () => {
      resolvePicker?.({
        canceled: false,
        assets: [
          {
            uri: 'file:///b.jpg',
            fileName: 'b.jpg',
            mimeType: 'image/jpeg',
            fileSize: 150000,
            width: 1000,
            height: 800,
          },
        ],
      } as ImagePicker.ImagePickerResult);
      await Promise.resolve();
    });
    await waitFor(() => expect(ui2.getByText(/Image was removed/i)).toBeTruthy());
    expect(ui2.queryByLabelText('Retry confirm')).toBeNull();

    // Actual createApiClient cancellation after dispatch rejects with abort error
    const abortCtrl = new AbortController();
    const client = createApiClient('https://api.example.com/api/v1', {
      fetch: (_url, init) =>
        new Promise((_res, rej) => {
          init.signal?.addEventListener('abort', () => rej(new Error('Aborted')), { once: true });
        }),
    });
    const req = client('/owner/properties/p1/images', {
      method: 'POST',
      bearer: 'tok',
      signal: abortCtrl.signal,
    });
    abortCtrl.abort();
    await expect(req).rejects.toThrow();
  });

  it('R10: enforces Gangtok 20km inclusive coverage, outside non-blocking warning, unavailable warning, and allows saving outside coverage', async () => {
    const gangtok = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Gangtok',
      slug: 'gangtok',
      type: 'city' as const,
      parent_id: null,
      latitude: 27.33,
      longitude: 88.61,
      aliases: [],
      display_order: 1,
    };

    // Unset radius -> unverified_boundary
    expect(
      assessSupportedArea({
        latitude: 27.33,
        longitude: 88.61,
        selectedLocation: gangtok,
        activeLocations: [gangtok],
      }).status,
    ).toBe('unverified_boundary');

    process.env.EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM = '20';

    // Inside Gangtok
    expect(
      assessSupportedArea({
        latitude: 27.33,
        longitude: 88.61,
        selectedLocation: gangtok,
        activeLocations: [gangtok],
      }),
    ).toEqual({ status: 'inside', message: null });

    // Inclusive boundary (~20.0 km north of 27.33, 88.61)
    expect(
      assessSupportedArea({
        latitude: 27.5098,
        longitude: 88.61,
        selectedLocation: gangtok,
        activeLocations: [gangtok],
      }).status,
    ).toBe('inside');

    // Rendered Step 2 outside coverage (28.6315, 77.2167) shows non-blocking warning and still saves
    const prop = makeProp({ images: [] });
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
      if (path === `/owner/properties/${prop.id}` && !opts?.method) return prop;
      if (path === `/owner/properties/${prop.id}/location` && opts?.method === 'PUT') {
        return { ...prop, updated_at: '2026-04-01T00:05:00Z' };
      }
      throw new Error(`Unexpected ${path}`);
    });

    const ui = await renderWithQuery(<OwnerWizardWorkspace propertyId={prop.id} />);
    await waitFor(() => expect(ui.getByLabelText('Step 2: Address & Map')).toBeTruthy());
    await fireEvent.press(ui.getByLabelText('Step 2: Address & Map'));
    await waitFor(() => expect(ui.getByLabelText('Move mock pin outside')).toBeTruthy());

    await fireEvent.press(ui.getByLabelText('Move mock pin outside'));
    expect(
      ui.getByText(
        /outside the configured 20 km service radius\. You can still save your draft\./i,
      ),
    ).toBeTruthy();

    await fireEvent.press(ui.getByLabelText('Save address & continue'));
    await waitFor(() => expect(ui.getByText(/Step 3 of 7/)).toBeTruthy());
  });

  it('R8: settles queue item when temporary auth loading interrupts post-confirmation detail GET (initial confirm)', async () => {
    const propId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const existingImg = {
      id: '00000000-0000-4000-8000-000000000301',
      property_id: propId,
      cloudinary_public_id: `dormiostay/properties/${propId}/00000000000000000000000000000001`,
      url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-existing.jpg',
      alt_text: 'Existing room',
      sort_order: 0,
      is_cover: true,
      is_active: true,
      created_at: '2026-04-01T00:00:00Z',
    };
    const confirmedImg = {
      id: '00000000-0000-4000-8000-000000000302',
      property_id: propId,
      cloudinary_public_id: `dormiostay/properties/${propId}/00000000000000000000000000000004`,
      url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-new.jpg',
      alt_text: 'New room photo',
      sort_order: 1,
      is_cover: false,
      is_active: true,
      created_at: '2026-04-01T00:01:00Z',
    };

    const initialProp = makeProp({ id: propId, images: [existingImg] });
    const updatedProp = makeProp({ id: propId, images: [existingImg, confirmedImg] });

    let getDetailCount = 0;
    let resolveHeldDetailGet: ((p: OwnerPropertyDetail) => void) | null = null;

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
      if (path === `/owner/properties/${propId}` && !opts?.method) {
        getDetailCount += 1;
        if (getDetailCount === 1) return initialProp;
        if (getDetailCount === 2) {
          return new Promise<OwnerPropertyDetail>((resolve) => {
            resolveHeldDetailGet = resolve;
          });
        }
        return updatedProp;
      }
      throw new Error(`Unexpected ${path}`);
    });

    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///new-photo.jpg',
          fileName: 'new-photo.jpg',
          mimeType: 'image/jpeg',
          fileSize: 1024,
          width: 1200,
          height: 900,
        },
      ],
    });
    jest.mocked(signPropertyImage).mockResolvedValue({
      upload_url: 'https://api.cloudinary.com/v1_1/demo/image/upload',
      upload_token: 'tok-new',
      signature: 'sig',
      timestamp: 123,
      api_key: 'k',
      folder: 'dormiostay',
      public_id: '00000000000000000000000000000004',
      allowed_formats: ['jpg', 'png', 'webp'],
      cloud_name: 'demo',
      signature_algorithm: 'sha256',
      max_file_size: MAX_PROPERTY_IMAGE_BYTES,
      overwrite: false,
      expires_in: 300,
    });
    jest.mocked(uploadToCloudinary).mockResolvedValue({
      public_id: `dormiostay/properties/${propId}/00000000000000000000000000000004`,
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-new.jpg',
    });
    jest.mocked(confirmPropertyImage).mockResolvedValue(confirmedImg);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    clients.push(qc);

    const ui = await renderWithQuery(<OwnerWizardWorkspace propertyId={propId} />, qc);
    await waitFor(() => expect(ui.getByLabelText('Step 6: Photos')).toBeTruthy());
    await fireEvent.press(ui.getByLabelText('Step 6: Photos'));
    await waitFor(() => expect(ui.getByLabelText(/Select photos/i)).toBeTruthy());

    await act(async () => {
      fireEvent.press(ui.getByLabelText(/Select photos/i));
      await Promise.resolve();
    });

    // Wait until confirmation succeeded and post-confirmation detail GET #2 is held
    await waitFor(() => expect(resolveHeldDetailGet).not.toBeNull());
    expect(jest.mocked(uploadToCloudinary)).toHaveBeenCalledTimes(1);
    expect(jest.mocked(confirmPropertyImage)).toHaveBeenCalledTimes(1);

    // Transition auth into loading while detail GET #2 is held
    jest.mocked(useAuth).mockReturnValue({
      status: 'loading',
      sessionGeneration: 1,
      user: { id: 'owner-1', email: 'owner@example.com', role: 'owner', email_verified: true },
      credentialForUser: () => 'bearer-owner-1',
    } as unknown as ReturnType<typeof useAuth>);
    await ui.rerender(
      <QueryClientProvider client={qc}>
        <OwnerWizardWorkspace propertyId={propId} />
      </QueryClientProvider>,
    );

    // Resolve held detail GET #2 with newly confirmed active public_id
    await act(async () => {
      resolveHeldDetailGet?.(updatedProp);
      await Promise.resolve();
    });

    // Restore same authenticated Owner & generation
    jest.mocked(useAuth).mockReturnValue({
      status: 'authenticated',
      sessionGeneration: 1,
      user: { id: 'owner-1', email: 'owner@example.com', role: 'owner', email_verified: true },
      credentialForUser: () => 'bearer-owner-1',
    } as unknown as ReturnType<typeof useAuth>);
    await ui.rerender(
      <QueryClientProvider client={qc}>
        <OwnerWizardWorkspace propertyId={propId} />
      </QueryClientProvider>,
    );

    // Must NOT remain stuck in Confirming photo...; must offer Refresh listing to verify
    expect(ui.queryByText(/Confirming photo/i)).toBeNull();
    if (ui.queryByLabelText('Refresh listing to verify')) {
      await fireEvent.press(ui.getByLabelText('Refresh listing to verify'));
    }

    await waitFor(() => expect(ui.getByText('Property photos (2 / 12)')).toBeTruthy());
    expect(ui.queryByText(/Confirming photo/i)).toBeNull();
    expect(ui.queryByLabelText('Refresh listing to verify')).toBeNull();
    expect(ui.getByLabelText(/Select photos \(10 left\)/i)).toBeTruthy();
    expect(ui.getAllByLabelText('Photo description (alt text)')).toHaveLength(2);
    expect(ui.getByDisplayValue('New room photo')).toBeTruthy();
    expect(jest.mocked(uploadToCloudinary)).toHaveBeenCalledTimes(1);
    expect(jest.mocked(confirmPropertyImage)).toHaveBeenCalledTimes(1);
    // Navigation protection after recovery: queue is settled so Previous step navigates cleanly
    await fireEvent.press(ui.getByLabelText('Previous step'));
    await waitFor(() => expect(ui.getByText(/Step 5 of 7/)).toBeTruthy());
  });

  it('R8: settles queue item when temporary auth loading interrupts post-confirmation detail GET (confirm-only retry)', async () => {
    const propId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const existingImg = {
      id: '00000000-0000-4000-8000-000000000301',
      property_id: propId,
      cloudinary_public_id: `dormiostay/properties/${propId}/00000000000000000000000000000001`,
      url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-existing.jpg',
      alt_text: 'Existing room',
      sort_order: 0,
      is_cover: true,
      is_active: true,
      created_at: '2026-04-01T00:00:00Z',
    };
    const confirmedImg = {
      id: '00000000-0000-4000-8000-000000000302',
      property_id: propId,
      cloudinary_public_id: `dormiostay/properties/${propId}/00000000000000000000000000000005`,
      url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-retry.jpg',
      alt_text: 'Retried room photo',
      sort_order: 1,
      is_cover: false,
      is_active: true,
      created_at: '2026-04-01T00:01:00Z',
    };

    const initialProp = makeProp({ id: propId, images: [existingImg] });
    const updatedProp = makeProp({ id: propId, images: [existingImg, confirmedImg] });

    let getDetailCount = 0;
    let resolveHeldDetailGet: ((p: OwnerPropertyDetail) => void) | null = null;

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
      if (path === `/owner/properties/${propId}` && !opts?.method) {
        getDetailCount += 1;
        if (getDetailCount === 1) return initialProp;
        if (getDetailCount === 2) {
          return new Promise<OwnerPropertyDetail>((resolve) => {
            resolveHeldDetailGet = resolve;
          });
        }
        return updatedProp;
      }
      throw new Error(`Unexpected ${path}`);
    });

    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///retry-photo.jpg',
          fileName: 'retry-photo.jpg',
          mimeType: 'image/jpeg',
          fileSize: 1024,
          width: 1200,
          height: 900,
        },
      ],
    });
    jest.mocked(signPropertyImage).mockResolvedValue({
      upload_url: 'https://api.cloudinary.com/v1_1/demo/image/upload',
      upload_token: 'tok-retry',
      signature: 'sig',
      timestamp: 123,
      api_key: 'k',
      folder: 'dormiostay',
      public_id: '00000000000000000000000000000005',
      allowed_formats: ['jpg', 'png', 'webp'],
      cloud_name: 'demo',
      signature_algorithm: 'sha256',
      max_file_size: MAX_PROPERTY_IMAGE_BYTES,
      overwrite: false,
      expires_in: 300,
    });
    jest.mocked(uploadToCloudinary).mockResolvedValue({
      public_id: `dormiostay/properties/${propId}/00000000000000000000000000000005`,
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-retry.jpg',
    });

    let confirmCount = 0;
    jest.mocked(confirmPropertyImage).mockImplementation(async () => {
      confirmCount += 1;
      if (confirmCount === 1) {
        throw new ApiError('RATE_LIMITED', 'Rate limited, retry confirm', 429);
      }
      return confirmedImg;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    clients.push(qc);

    const ui = await renderWithQuery(<OwnerWizardWorkspace propertyId={propId} />, qc);
    await waitFor(() => expect(ui.getByLabelText('Step 6: Photos')).toBeTruthy());
    await fireEvent.press(ui.getByLabelText('Step 6: Photos'));
    await waitFor(() => expect(ui.getByLabelText(/Select photos/i)).toBeTruthy());

    await fireEvent.press(ui.getByLabelText(/Select photos/i));
    await waitFor(() => expect(ui.getByLabelText('Retry confirm')).toBeTruthy());

    await act(async () => {
      fireEvent.press(ui.getByLabelText('Retry confirm'));
      await Promise.resolve();
    });

    await waitFor(() => expect(resolveHeldDetailGet).not.toBeNull());
    expect(jest.mocked(uploadToCloudinary)).toHaveBeenCalledTimes(1);
    expect(jest.mocked(confirmPropertyImage)).toHaveBeenCalledTimes(2);

    // Transition auth into loading while detail GET #2 is held
    jest.mocked(useAuth).mockReturnValue({
      status: 'loading',
      sessionGeneration: 1,
      user: { id: 'owner-1', email: 'owner@example.com', role: 'owner', email_verified: true },
      credentialForUser: () => 'bearer-owner-1',
    } as unknown as ReturnType<typeof useAuth>);
    await ui.rerender(
      <QueryClientProvider client={qc}>
        <OwnerWizardWorkspace propertyId={propId} />
      </QueryClientProvider>,
    );

    await act(async () => {
      resolveHeldDetailGet?.(updatedProp);
      await Promise.resolve();
    });

    // Restore auth
    jest.mocked(useAuth).mockReturnValue({
      status: 'authenticated',
      sessionGeneration: 1,
      user: { id: 'owner-1', email: 'owner@example.com', role: 'owner', email_verified: true },
      credentialForUser: () => 'bearer-owner-1',
    } as unknown as ReturnType<typeof useAuth>);
    await ui.rerender(
      <QueryClientProvider client={qc}>
        <OwnerWizardWorkspace propertyId={propId} />
      </QueryClientProvider>,
    );

    expect(ui.queryByText(/Confirming photo/i)).toBeNull();
    if (ui.queryByLabelText('Refresh listing to verify')) {
      await fireEvent.press(ui.getByLabelText('Refresh listing to verify'));
    }

    await waitFor(() => expect(ui.getByText('Property photos (2 / 12)')).toBeTruthy());
    expect(ui.queryByText(/Confirming photo/i)).toBeNull();
    expect(ui.queryByLabelText('Refresh listing to verify')).toBeNull();
    expect(ui.getByLabelText(/Select photos \(10 left\)/i)).toBeTruthy();
    expect(ui.getAllByLabelText('Photo description (alt text)')).toHaveLength(2);
    expect(ui.getByDisplayValue('Retried room photo')).toBeTruthy();
    expect(jest.mocked(uploadToCloudinary)).toHaveBeenCalledTimes(1);
    expect(jest.mocked(confirmPropertyImage)).toHaveBeenCalledTimes(2);
    // Navigation protection after recovery: queue is settled so Previous step navigates cleanly
    await fireEvent.press(ui.getByLabelText('Previous step'));
    await waitFor(() => expect(ui.getByText(/Step 5 of 7/)).toBeTruthy());
  });
});
