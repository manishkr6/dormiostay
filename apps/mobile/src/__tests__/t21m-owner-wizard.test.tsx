import React from 'react';
import { Alert, BackHandler } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import OwnerPropertiesScreen from '../../app/owner/properties/index';
import { OwnerWizardWorkspace } from '../components/owner/wizard/OwnerWizardWorkspace';
import { ApiError } from '../lib/api-client';
import { apiClient } from '../lib/client';
import { assessSupportedArea, autocompleteGeo, formatGeoFallbackMessage } from '../lib/geo-api';
import {
  resolveDeterministicResumeStep,
  roomFormSchema,
  type OwnerPropertyDetail,
} from '../lib/owner-properties-api';
import { clearWizardSessionStore } from '../lib/owner-wizard-session';
import { useAuth } from '../providers/auth-context';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBeforeRemoveListeners = new Set<
  (event: { preventDefault: () => void; data: { action: unknown } }) => void
>();
const mockDispatch = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useNavigation: () => ({
    addListener: (
      event: string,
      cb: (event: { preventDefault: () => void; data: { action: unknown } }) => void,
    ) => {
      if (event === 'beforeRemove') {
        mockBeforeRemoveListeners.add(cb);
        return () => mockBeforeRemoveListeners.delete(cb);
      }
      return () => {};
    },
    dispatch: mockDispatch,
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

jest.mock('../providers/auth-context', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../lib/client', () => ({
  apiClient: jest.fn(),
}));

jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    categories: { data: [{ id: '11111111-1111-4111-8111-111111111111', name: 'PG / Hostel' }] },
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
    },
    amenities: {
      data: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          slug: 'wifi',
          name: 'Wi-Fi',
          category: 'core',
          icon: null,
        },
      ],
    },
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
          accessibilityLabel: 'Place mock pin',
          onPress: () => onChange({ latitude: 28.68, longitude: 77.21 }),
        },
        React.createElement(Text, null, 'Mock Map'),
      ),
  };
});

function makeBackendProperty(overrides: Partial<OwnerPropertyDetail> = {}): OwnerPropertyDetail {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    owner_id: 'owner-1',
    name: 'Sunrise Student Residency',
    slug: 'sunrise-student-residency',
    category_id: '11111111-1111-4111-8111-111111111111',
    description: 'Clean rooms near campus',
    gender_policy: null,
    food_policy: null,
    visitor_policy: null,
    curfew_time: null,
    smoking_policy: null,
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
    location: null,
    rooms: [],
    images: [],
    amenity_ids: [],
    ...overrides,
  };
}

const createdClients: QueryClient[] = [];

async function renderWithQuery(node: React.ReactElement, existingClient?: QueryClient) {
  const qc =
    existingClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
  if (!existingClient) createdClients.push(qc);
  const rendered = await render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
  return { qc, ...rendered };
}

afterEach(() => {
  while (createdClients.length > 0) {
    createdClients.pop()?.clear();
  }
  mockBeforeRemoveListeners.clear();
});

beforeEach(() => {
  jest.clearAllMocks();
  clearWizardSessionStore();
  onlineManager.setOnline(true);
  jest.mocked(useAuth).mockReturnValue({
    status: 'authenticated',
    sessionGeneration: 1,
    user: { id: 'owner-1', email: 'owner@example.com', role: 'owner', email_verified: true },
    profile: null,
    authDisabled: false,
    sessionNotice: null,
    clearSessionNotice: jest.fn(),
    login: jest.fn(),
    logout: jest.fn(),
    syncProfile: jest.fn(),
    credentialForUser: () => 'bearer-owner-1',
    refreshSession: jest.fn(),
  } as unknown as ReturnType<typeof useAuth>);
});

describe('T-21M Consolidated Contract & Lifecycle Regressions', () => {
  it('does not acquire credentials during render when auth is loading or guest', async () => {
    const credentialSpy = jest.fn(() => 'should-not-be-called');
    jest.mocked(useAuth).mockReturnValue({
      status: 'loading',
      sessionGeneration: 1,
      user: { id: 'owner-1', role: 'owner', email_verified: true },
      credentialForUser: credentialSpy,
    } as unknown as ReturnType<typeof useAuth>);

    const ui = await renderWithQuery(<OwnerWizardWorkspace />);
    expect(credentialSpy).not.toHaveBeenCalled();
    expect(ui.getByText(/Revalidating session/i)).toBeTruthy();
  });

  it('renders real backend OwnerPropertyDetail[] array on OwnerPropertiesScreen', async () => {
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
      if (path === '/owner/properties') {
        return [
          makeBackendProperty({
            id: '00000000-0000-4000-8000-000000000002',
            name: 'North Campus PG',
            status: 'changes_requested',
            review_notes: 'Add clearer exterior photo',
            location: {
              id: 'loc-rec-1',
              property_id: '00000000-0000-4000-8000-000000000002',
              location_id: '22222222-2222-4222-8222-222222222222',
              private_full_address: '14 Bungalow Rd',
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
                property_id: '00000000-0000-4000-8000-000000000002',
                sharing_type: 'double',
                description: 'Twin',
                monthly_rent: 9500,
                security_deposit: 9500,
                additional_charges: null,
                total_beds: 4,
                available_beds: 2,
                is_active: true,
                created_at: '2026-04-01T00:00:00Z',
                updated_at: '2026-04-01T00:00:00Z',
              },
            ],
            images: [
              {
                id: '00000000-0000-4000-8000-000000000301',
                property_id: '00000000-0000-4000-8000-000000000002',
                cloudinary_public_id:
                  'dormiostay/properties/00000000-0000-4000-8000-000000000002/00000000000000000000000000000001',
                url: 'https://res.cloudinary.com/demo/image/upload/v1/pub-1.jpg',
                alt_text: 'Front gate',
                sort_order: 0,
                is_cover: true,
                is_active: true,
              },
            ],
          }),
        ];
      }
      throw new Error(`Unexpected path ${path}`);
    });

    const ui = await renderWithQuery(<OwnerPropertiesScreen />);
    await waitFor(() => {
      expect(ui.getByText('North Campus PG')).toBeTruthy();
    });
    expect(ui.getByText('Kamla Nagar')).toBeTruthy();
    expect(ui.getByText(/From ₹9,500\/mo/)).toBeTruthy();
    expect(ui.getByText('2/4 beds')).toBeTruthy();
    expect(ui.getByText('1 photo(s)')).toBeTruthy();
    expect(ui.getByText(/Add clearer exterior photo/)).toBeTruthy();
    expect(ui.getByLabelText('Fix requested changes')).toBeTruthy();
  });

  it('links only an approved listing to its public page (T-39)', async () => {
    const statuses = [
      'draft',
      'pending_review',
      'changes_requested',
      'approved',
      'rejected',
      'suspended',
      'archived',
    ] as const;
    jest.mocked(apiClient).mockImplementation(async (path) => {
      if (path === '/users/me/profile')
        return {
          account: { id: 'owner-1', owner_application_status: 'approved' },
          profile: { full_name: 'Owner One' },
        };
      if (path === '/owner/properties')
        return statuses.map((status, i) =>
          makeBackendProperty({
            id: `00000000-0000-4000-8000-00000000001${i}`,
            name: `The ${status} one`,
            slug: `the-${status.replace('_', '-')}-one`,
            status,
          }),
        );
      throw new Error(`Unexpected path ${path}`);
    });
    const ui = await renderWithQuery(<OwnerPropertiesScreen />);
    await waitFor(() => expect(ui.getByText('The approved one')).toBeTruthy());
    const links = ui.getAllByLabelText(/^View the public page of/);
    expect(links).toHaveLength(1);
    await fireEvent.press(ui.getByLabelText('View the public page of The approved one'));
    expect(mockPush).toHaveBeenCalledWith('/properties/the-approved-one');
  });

  it('deterministically resolves server-draft resume steps matching Web & T-22', () => {
    expect(resolveDeterministicResumeStep(makeBackendProperty())).toBe(1);
    const withLocation = makeBackendProperty({
      location: {
        id: 'l1',
        property_id: '00000000-0000-4000-8000-000000000001',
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
    });
    expect(resolveDeterministicResumeStep(withLocation)).toBe(2);
    const withRoom = makeBackendProperty({
      ...withLocation,
      rooms: [
        {
          id: '00000000-0000-4000-8000-000000000101',
          property_id: '00000000-0000-4000-8000-000000000001',
          sharing_type: 'four',
          description: null,
          monthly_rent: 6500,
          security_deposit: 6500,
          additional_charges: null,
          total_beds: 8,
          available_beds: 4,
          is_active: true,
          created_at: '2026-04-01T00:00:00Z',
          updated_at: '2026-04-01T00:00:00Z',
        },
      ],
    });
    expect(resolveDeterministicResumeStep(withRoom)).toBe(3);
    const withAmenity = makeBackendProperty({
      ...withRoom,
      amenity_ids: ['33333333-3333-4333-8333-333333333333'],
    });
    expect(resolveDeterministicResumeStep(withAmenity)).toBe(4);
    const withRules = makeBackendProperty({
      ...withAmenity,
      gender_policy: 'coed',
      food_policy: 'included',
      visitor_policy: 'allowed_daytime',
      smoking_policy: 'not_allowed',
    });
    expect(resolveDeterministicResumeStep(withRules)).toBe(5);
    const withImages = makeBackendProperty({
      ...withRules,
      images: [
        {
          id: 'img-1',
          property_id: '00000000-0000-4000-8000-000000000001',
          cloudinary_public_id:
            'dormiostay/properties/00000000-0000-4000-8000-000000000001/00000000000000000000000000000001',
          url: 'https://res.cloudinary.com/demo/image/upload/v1/p1.jpg',
          alt_text: 'Front',
          sort_order: 0,
          is_cover: true,
          is_active: true,
        },
      ],
    });
    expect(resolveDeterministicResumeStep(withImages)).toBe(6);
  });

  it('sends backend-compatible create, location, room, rules, and submit payloads', async () => {
    let currentProp = makeBackendProperty();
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
        currentProp = makeBackendProperty({
          name: (opts.body as { name: string }).name,
        });
        return currentProp;
      }
      if (path === '/owner/properties/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') {
        return currentProp;
      }
      if (
        path === '/owner/properties/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/location' &&
        opts?.method === 'PUT'
      ) {
        const b = opts.body as Record<string, unknown>;
        currentProp = makeBackendProperty({
          ...currentProp,
          updated_at: '2026-04-01T00:01:00Z',
          location: {
            id: 'loc-1',
            property_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            location_id: b.location_id as string,
            private_full_address: b.private_full_address as string,
            public_address_text: b.public_address_text as string,
            latitude: b.latitude as number,
            longitude: b.longitude as number,
            public_latitude: b.latitude as number,
            public_longitude: b.longitude as number,
            show_exact_location: Boolean(b.show_exact_location),
            landmark: (b.landmark as string | null) ?? null,
            created_at: '2026-04-01T00:01:00Z',
            updated_at: '2026-04-01T00:01:00Z',
          },
        });
        return currentProp;
      }
      if (
        path === '/owner/properties/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/rooms' &&
        opts?.method === 'POST'
      ) {
        const b = opts.body as Record<string, unknown>;
        const room = {
          id: '00000000-0000-4000-8000-000000000102',
          property_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          sharing_type: b.sharing_type as 'double',
          description: (b.description as string | null) ?? null,
          monthly_rent: b.monthly_rent as number,
          security_deposit: b.security_deposit as number,
          additional_charges: null,
          total_beds: b.total_beds as number,
          available_beds: b.available_beds as number,
          is_active: true,
          created_at: '2026-04-01T00:02:00Z',
          updated_at: '2026-04-01T00:02:00Z',
        };
        currentProp = { ...currentProp, rooms: [room], updated_at: '2026-04-01T00:02:00Z' };
        return room;
      }
      throw new Error(`Unexpected call ${opts?.method ?? 'GET'} ${path}`);
    });

    const ui = await renderWithQuery(<OwnerWizardWorkspace />);
    await waitFor(() => expect(ui.getByLabelText('Property name')).toBeTruthy());

    await fireEvent.changeText(ui.getByLabelText('Property name'), 'Sunrise Student Residency');
    await fireEvent.press(ui.getByLabelText('Create draft & continue'));

    await waitFor(() => expect(ui.getByText(/Step 2 of 7/)).toBeTruthy());
    expect(apiClient).toHaveBeenCalledWith(
      '/owner/properties',
      expect.objectContaining({
        method: 'POST',
        bearer: 'bearer-owner-1',
        body: {
          name: 'Sunrise Student Residency',
          category_id: '11111111-1111-4111-8111-111111111111',
          description: null,
        },
      }),
    );

    await fireEvent.changeText(
      ui.getByLabelText('Private full address'),
      '14B Bungalow Road, Kamla Nagar',
    );
    await fireEvent.changeText(
      ui.getByLabelText('Public area summary'),
      'Kamla Nagar, North Campus',
    );
    await fireEvent.press(ui.getByLabelText('Place mock pin'));
    await fireEvent.press(ui.getByLabelText('Save address & continue'));

    await waitFor(() => expect(ui.getByText(/Step 3 of 7/)).toBeTruthy());
    expect(apiClient).toHaveBeenCalledWith(
      '/owner/properties/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/location',
      expect.objectContaining({
        method: 'PUT',
        bearer: 'bearer-owner-1',
        body: expect.objectContaining({
          location_id: '22222222-2222-4222-8222-222222222222',
          private_full_address: '14B Bungalow Road, Kamla Nagar',
          public_address_text: 'Kamla Nagar, North Campus',
          latitude: 28.68,
          longitude: 77.21,
          show_exact_location: false,
        }),
      }),
    );

    await fireEvent.changeText(ui.getByLabelText('Monthly rent (₹)'), '9500');
    await fireEvent.press(ui.getByLabelText('Add room'));

    await waitFor(() => expect(ui.getByText(/₹9,500\/month/)).toBeTruthy());
    expect(apiClient).toHaveBeenCalledWith(
      '/owner/properties/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/rooms',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          sharing_type: 'double',
          monthly_rent: 9500,
          security_deposit: 0,
          total_beds: 2,
          available_beds: 2,
        }),
      }),
    );
  });

  it('preserves failed room input and enforces ambiguous create recovery without picking unrelated drafts', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    createdClients.push(qc);
    qc.setQueryData(
      ['owner-properties', 'owner-1', 1, 'list'],
      [makeBackendProperty({ id: '00000000-0000-4000-8000-000000000003' })],
    );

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
        throw new ApiError('TIMEOUT', 'Request timed out', 0);
      }
      if (path === '/owner/properties') {
        // Two new listings returned -> ambiguous, must NOT auto-pick
        return [
          makeBackendProperty({ id: '00000000-0000-4000-8000-000000000003' }),
          makeBackendProperty({ id: '00000000-0000-4000-8000-000000000004' }),
          makeBackendProperty({ id: '00000000-0000-4000-8000-000000000005' }),
        ];
      }
      throw new Error(`Unexpected call ${path}`);
    });

    const ui = await renderWithQuery(<OwnerWizardWorkspace />, qc);
    await waitFor(() => expect(ui.getByLabelText('Property name')).toBeTruthy());

    await fireEvent.changeText(ui.getByLabelText('Property name'), 'Ambiguous Create PG');
    await fireEvent.press(ui.getByLabelText('Create draft & continue'));

    await waitFor(() => expect(ui.getByLabelText('Reconcile listings')).toBeTruthy());
    expect(ui.getByLabelText('Create draft & continue').props.accessibilityState.disabled).toBe(
      true,
    );

    // Remount preserves createUncertain lock
    await ui.unmount();
    const uiRemount = await renderWithQuery(<OwnerWizardWorkspace />, qc);
    await waitFor(() => expect(uiRemount.getByLabelText('Reconcile listings')).toBeTruthy());

    await fireEvent.press(uiRemount.getByLabelText('Reconcile listings'));
    await waitFor(() =>
      expect(uiRemount.getByText(/Select your draft below \(3 found\)/i)).toBeTruthy(),
    );
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('retains failed room inputs and enforces dirty-step and native beforeRemove navigation protection', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const backSpy = jest.spyOn(BackHandler, 'addEventListener');
    const prop = makeBackendProperty({
      location: {
        id: 'l1',
        property_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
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
    });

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
      if (path === '/owner/properties/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') return prop;
      if (
        path === '/owner/properties/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/rooms' &&
        opts?.method === 'POST'
      ) {
        throw new ApiError('VALIDATION_ERROR', 'Server rejected rent.', 422);
      }
      throw new Error(`Unexpected call ${path}`);
    });

    const ui = await renderWithQuery(
      <OwnerWizardWorkspace propertyId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" />,
    );
    await waitFor(() => expect(ui.getByLabelText('Monthly rent (₹)')).toBeTruthy());

    await fireEvent.changeText(ui.getByLabelText('Monthly rent (₹)'), '12500');
    await fireEvent.press(ui.getByLabelText('Add room'));

    await waitFor(() => expect(ui.getByText('Server rejected rent.')).toBeTruthy());
    // Failed save must preserve user-entered rent
    expect(ui.getByLabelText('Monthly rent (₹)').props.value).toBe('12500');

    // Step switching while dirty triggers confirmation
    await fireEvent.press(ui.getByLabelText('Step 1: Basic Info'));
    expect(alertSpy).toHaveBeenCalledWith(
      'Discard unsaved changes?',
      expect.any(String),
      expect.any(Array),
    );
    expect(backSpy).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));

    // Native beforeRemove while dirty calls preventDefault()
    const preventDefault = jest.fn();
    for (const listener of mockBeforeRemoveListeners) {
      listener({ preventDefault, data: { action: { type: 'GO_BACK' } } });
    }
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('conceals wizard on 403 refusal, blocks subsequent reads in same session, and clears on re-login', async () => {
    const readyProp = makeBackendProperty({
      id: '00000000-0000-4000-8000-000000000001',
      location: {
        id: 'l1',
        property_id: '00000000-0000-4000-8000-000000000001',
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
          property_id: '00000000-0000-4000-8000-000000000001',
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
          property_id: '00000000-0000-4000-8000-000000000001',
          cloudinary_public_id:
            'dormiostay/properties/00000000-0000-4000-8000-000000000001/00000000000000000000000000000001',
          url: 'https://res.cloudinary.com/demo/image/upload/v1/p1.jpg',
          alt_text: 'Room view',
          sort_order: 0,
          is_cover: true,
          is_active: true,
        },
      ],
      gender_policy: 'coed',
      food_policy: 'included',
      visitor_policy: 'allowed_daytime',
      smoking_policy: 'not_allowed',
    });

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
      if (path === '/owner/properties/00000000-0000-4000-8000-000000000001') {
        return readyProp;
      }
      if (path === '/owner/properties/00000000-0000-4000-8000-000000000001/submit') {
        throw new ApiError('OWNER_NOT_APPROVED', 'Owner approval revoked.', 403);
      }
      throw new Error(`Unexpected call ${path}`);
    });

    const ui = await renderWithQuery(
      <OwnerWizardWorkspace propertyId="00000000-0000-4000-8000-000000000001" />,
    );
    await waitFor(() => expect(ui.getByLabelText('Submit for review')).toBeTruthy());

    await fireEvent.press(ui.getByLabelText('Submit for review'));
    await waitFor(() => expect(ui.getByText('Owner approval revoked.')).toBeTruthy());
    expect(ui.queryByLabelText('Submit for review')).toBeNull();
    await ui.unmount();

    // Same sessionGeneration stays concealed and does not dispatch new property reads
    const callsBeforeList = jest.mocked(apiClient).mock.calls.length;
    const listUi = await renderWithQuery(<OwnerPropertiesScreen />);
    expect(listUi.getByText('Owner approval revoked.')).toBeTruthy();
    expect(jest.mocked(apiClient).mock.calls.length).toBe(callsBeforeList);
    await listUi.unmount();

    // Re-login (new sessionGeneration) restores clean state
    jest.mocked(useAuth).mockReturnValue({
      status: 'authenticated',
      sessionGeneration: 2,
      user: { id: 'owner-1', email: 'owner@example.com', role: 'owner', email_verified: true },
      credentialForUser: () => 'bearer-owner-2',
    } as unknown as ReturnType<typeof useAuth>);

    const reloginUi = await renderWithQuery(
      <OwnerWizardWorkspace propertyId="00000000-0000-4000-8000-000000000001" />,
    );
    await waitFor(() => expect(reloginUi.getByLabelText('Submit for review')).toBeTruthy());
  });

  it('enforces T-22 submission completeness and parses GeoAutocompleteResponse { suggestions, cached }', async () => {
    const completeProp = makeBackendProperty({
      id: '00000000-0000-4000-8000-000000000001',
      location: {
        id: 'l1',
        property_id: '00000000-0000-4000-8000-000000000001',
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
          property_id: '00000000-0000-4000-8000-000000000001',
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
          property_id: '00000000-0000-4000-8000-000000000001',
          cloudinary_public_id:
            'dormiostay/properties/00000000-0000-4000-8000-000000000001/00000000000000000000000000000001',
          url: 'https://res.cloudinary.com/demo/image/upload/v1/p1.jpg',
          alt_text: 'Room view',
          sort_order: 0,
          is_cover: true,
          is_active: true,
        },
      ],
      // Missing house rules -> T-22 must block submission
      gender_policy: null,
      food_policy: null,
      visitor_policy: null,
      smoking_policy: null,
    });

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
      if (path === '/owner/properties/00000000-0000-4000-8000-000000000001') return completeProp;
      if (path.startsWith('/geo/autocomplete')) {
        return {
          suggestions: [
            {
              attribution: 'Geoapify',
              formatted: '12 College Rd, Kamla Nagar, Delhi',
              address_line1: '12 College Rd',
              suburb: 'Kamla Nagar',
              city: 'Delhi',
              lat: 28.68,
              lon: 77.21,
              place_id: 'pl-1',
              country_code: 'in',
            },
          ],
          cached: true,
        };
      }
      throw new Error(`Unexpected call ${path}`);
    });

    const ui = await renderWithQuery(
      <OwnerWizardWorkspace propertyId="00000000-0000-4000-8000-000000000001" />,
    );
    await waitFor(() =>
      expect(ui.getByText(/Set gender, food, visitor, and smoking policies/i)).toBeTruthy(),
    );
    expect(ui.getByLabelText('Submit for review').props.accessibilityState.disabled).toBe(true);

    const geoRes = await autocompleteGeo('Kamla Nagar', 'owner-1:1', 'bearer-owner-1');
    expect(geoRes.cached).toBe(true);
    expect(geoRes.suggestions[0]?.suburb).toBe('Kamla Nagar');
    expect(formatGeoFallbackMessage(new ApiError('GEO_QUOTA_EXCEEDED', 'Quota', 429))).toMatch(
      /temporarily busy/i,
    );
    expect(
      assessSupportedArea({
        latitude: 28.68,
        longitude: 77.21,
        selectedLocation: null,
        activeLocations: [],
      }).status,
    ).toBe('unverified_boundary');

    // Room validation rejects invalid beds
    expect(
      roomFormSchema.safeParse({
        sharing_type: 'double',
        monthly_rent: 8000,
        security_deposit: 0,
        total_beds: 2,
        available_beds: 3,
      }).success,
    ).toBe(false);
  });

  it('refuses offline writes without queuing mutations', async () => {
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
      throw new Error(`Unexpected call ${path}`);
    });

    const ui = await renderWithQuery(<OwnerWizardWorkspace />);
    await waitFor(() => expect(ui.getByLabelText('Property name')).toBeTruthy());

    await act(async () => {
      onlineManager.setOnline(false);
    });
    await fireEvent.changeText(ui.getByLabelText('Property name'), 'Offline PG');
    await fireEvent.press(ui.getByLabelText('Create draft & continue'));

    await waitFor(() => expect(ui.getByText(/You are offline/i)).toBeTruthy());
    expect(apiClient).not.toHaveBeenCalledWith(
      '/owner/properties',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
