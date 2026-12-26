import React from 'react';
import { AccessibilityInfo, Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HostApplicationSection } from '../components/host-application-section';
import { ApiError } from '../lib/api-client';
import { cleanPhoneInput, contactPhoneError } from '../lib/contact-phone';
import { readDevicePosition } from '../lib/device-location';
import { endSession } from '../lib/session-end';

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///c/' } },
  File: function File() {
    return { exists: true, size: 8, bytes: async () => new Uint8Array(8), delete: () => undefined };
  },
}));
jest.mock('../lib/device-location', () => ({ readDevicePosition: jest.fn() }));

const mockRequest = jest.fn();
jest.mock('../lib/client', () => ({ apiClient: (...args: unknown[]) => mockRequest(...args) }));

const mockPlace = (
  id: string,
  name: string,
  type: string,
  latitude: number | null,
  longitude: number | null,
) => ({ id, name, type, latitude, longitude, parent_id: null, aliases: [], display_order: 1 });
const mockLocations = [
  mockPlace('sikkim', 'Sikkim', 'state', null, null),
  mockPlace('gangtok', 'Gangtok', 'city', 27.3314, 88.6138),
  mockPlace('tadong', 'Tadong', 'neighbourhood', 27.311, 88.597),
  mockPlace('majitar', 'Majitar', 'neighbourhood', 27.1885, 88.498),
];
jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({ locations: { data: mockLocations, error: null } }),
}));

const mockUser = { id: 'owner-1', role: 'owner', email_verified: true };
const mockCredential = jest.fn();
const mockAuth = {
  user: mockUser,
  sessionGeneration: 1,
  credentialForUser: () => mockCredential(),
  refreshSession: jest.fn(async () => mockUser),
};
jest.mock('../providers/auth-context', () => ({ useAuth: () => mockAuth }));

const position = readDevicePosition as jest.Mock;
const at = (accuracyMetres: number, latitude = 27.3111, longitude = 88.5971) =>
  position.mockResolvedValue({
    status: 'found',
    position: { latitude, longitude, accuracyMetres },
  });

const ADDRESS = '5th Mile, Tadong, Gangtok 737102, India';
const SAVED = {
  id: 'app-1',
  status: 'draft',
  legal_name: 'Karma Bhutia',
  business_name: null,
  contact_phone: '+91 98765 43210',
  property_address: 'Old house, Tadong',
  city_location_id: null as string | null,
  notes: null,
  review_notes: null as string | null,
  documents: [] as unknown[],
};
const DOCUMENT = {
  id: 'doc-1',
  doc_type: 'property_proof',
  content_type: 'application/pdf',
  size_bytes: 2048,
  status: 'uploaded',
  created_at: '2026-12-11T00:00:00Z',
};

let application: typeof SAVED | null;
let reverse: jest.Mock;
const scrollTo = jest.fn();
const saves = () => mockRequest.mock.calls.filter(([, options]) => options?.body);
const lookups = () => mockRequest.mock.calls.filter(([path]) => path.startsWith('/geo/reverse'));

beforeEach(() => {
  jest.clearAllMocks();
  // Unsaved entries outlive the screen, so each test starts after a sign-out.
  endSession({ interrupted: false, nextUserId: null });
  application = null;
  reverse = jest.fn(async () => ({
    result: { formatted: ADDRESS, suburb: 'Tadong', city: 'Gangtok', country_code: 'in' },
  }));
  position.mockResolvedValue({ status: 'unavailable' });
  mockCredential.mockReset().mockReturnValue('native-bearer-token');
  mockRequest.mockImplementation(async (path: string, options?: { body?: object }) => {
    if (path.startsWith('/geo/reverse')) return reverse();
    if (options?.body) return { ...SAVED, ...application, ...options.body, status: 'draft' };
    return { application };
  });
});

async function open(saved: Partial<typeof SAVED> | null = {}) {
  application = saved && { ...SAVED, ...saved };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <QueryClientProvider client={client}>
        <HostApplicationSection onScrollTo={scrollTo} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  await screen.findByText('01. Host & Property Details');
}
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const tab = (name: string) => screen.getByRole('tab', { name });
const pressTab = (name: string) => fireEvent.press(tab(name));
const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, text: string) => fireEvent.changeText(field(label), text);
const readiness = () => within(screen.getByTestId('host-readiness'));
const detect = async () => {
  await press('Use Current Location');
  await waitFor(() => expect(screen.queryByText('Detecting...')).toBeNull());
};

describe('header, stepper, and sticky footer', () => {
  it('renders the application header card, 3-step stepper, and sticky footer', async () => {
    await open(null);
    expect(screen.getByText('Host Verification Application')).toBeTruthy();
    expect(screen.getByText('In Progress')).toBeTruthy();
    expect(
      screen.getByText(
        'Complete your verification to list properties and start hosting guests on DormioStay.',
      ),
    ).toBeTruthy();

    const stepper = within(screen.getByTestId('host-progress-stepper'));
    expect(stepper.getByText('Steps to Complete')).toBeTruthy();
    expect(stepper.getByText('0% Complete')).toBeTruthy();
    expect(stepper.getByText('Step 1 of 3 • Host & Property Details')).toBeTruthy();

    // Collapsed section peek for Step 2
    expect(screen.getByText('Verification documents')).toBeTruthy();
    expect(screen.getByText('Next step • Upload 1 proof')).toBeTruthy();

    // Sticky footer buttons and help link
    expect(button('Save Draft')).toBeTruthy();
    expect(button('Continue')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Need help? Contact dormiostay@gmail.com' }),
    ).toBeTruthy();

    // Navigate through steps via Continue
    await press('Continue');
    // Moving on does not complete anything.
    expect(stepper.getByText('0% Complete')).toBeTruthy();
    expect(stepper.getByText('Step 2 of 3 • Verification Documents')).toBeTruthy();
    expect(button('Choose & upload file')).toBeTruthy();

    await press('Continue');
    expect(stepper.getByText('Step 3 of 3 • Review & Submit')).toBeTruthy();
    expect(button('Submit application')).toBeTruthy();
  });

  it('shows the progress that was really made', async () => {
    await open(null);
    const stepper = within(screen.getByTestId('host-progress-stepper'));
    await type('Legal full name', 'Karma Bhutia');
    expect(stepper.getByText('20% Complete')).toBeTruthy();
    await type('Contact phone', '9876543210');
    await type('Property address', 'Old house, Tadong');
    expect(stepper.getByText('60% Complete')).toBeTruthy();
    expect(tab('Step 1: Host & Property Details').props.accessibilityValue.text).toBe('Complete');
    expect(tab('Step 2: Verification Documents').props.accessibilityValue.text).toBe(
      'Not complete',
    );
  });

  it.each([
    ['draft', '80% Complete'],
    ['submitted', '100% Complete'],
  ])('shows a %s application with a document as %s', async (status, percent) => {
    await open({ status, documents: [DOCUMENT] });
    expect(screen.getByText(percent)).toBeTruthy();
  });

  it('opens Step 2 when tapping the collapsed Verification documents peek', async () => {
    await open(null);
    await press('Verification documents, Next step: Upload 1 proof');
    expect(button('Choose & upload file')).toBeTruthy();
    expect(scrollTo).toHaveBeenCalledWith(0);
  });
});

describe('contact phone', () => {
  it('keeps only the characters of a phone number', () => {
    expect(cleanPhoneInput('98a76')).toBe('9876');
    expect(cleanPhoneInput('Call: +91 98765-43210 (home)')).toBe('+91 98765-43210 ');
    expect(cleanPhoneInput('98+76')).toBe('9876');
  });

  it.each([
    ['+91 98765 43210', null],
    ['9876543210', null],
    ['98765', /at least 10 digits/],
    ['919876543210', /Start a 12-digit contact phone number with \+91/],
    ['', /Enter a contact phone number/],
  ])('checks %p', (value, expected) => {
    if (expected) expect(contactPhoneError(value)).toMatch(expected);
    else expect(contactPhoneError(value)).toBeNull();
  });

  it('drops letters that are typed or pasted, and points out a short number on leaving', async () => {
    await open(null);
    await type('Contact phone', 'abc');
    expect(field('Contact phone').props.value).toBe('');
    await fireEvent(field('Contact phone'), 'blur');
    expect(screen.queryByText(/contact phone number/)).toBeNull();
    await type('Contact phone', 'tel 98765');
    expect(field('Contact phone').props.value).toBe('98765');
    await fireEvent(field('Contact phone'), 'blur');
    expect(screen.getByText(/at least 10 digits/)).toBeTruthy();

    await type('Contact phone', '+91 98765 43210');
    expect(screen.queryByText(/at least 10 digits/)).toBeNull();
    await pressTab('Step 3: Review & Submit');
    expect(readiness().getByLabelText('Contact phone, done')).toBeTruthy();
  });

  it.each([
    ['98765 43210', '+91 98765 43210', '98765 43210', true],
    ['+91 98765 43210', '+91 98765 43210', '98765 43210', true],
    ['+977 9812345678', '+977 9812345678', '+977 9812345678', false],
  ])('saves %p with the code on screen, as %p', async (typed, stored, shown, code) => {
    await open();
    await type('Contact phone', typed);
    expect(field('Contact phone').props.value).toBe(shown);
    expect(screen.queryByText('+91') !== null).toBe(code);
    await press('Save Draft');
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(JSON.stringify(saves()[0])).toContain(`"contact_phone":"${stored}"`);
  });

  it.each([
    ['98765 432', /at least 10 digits/],
    ['919876543210', /Enter only the 10 digits after \+91/],
    ['912345678901', /Enter only the 10 digits after \+91/],
    ['09876543210', /Enter only the 10 digits after \+91/],
  ])('refuses %p after +91 and leaves the digits as typed', async (typed, message) => {
    await open();
    await type('Contact phone', typed);
    expect(field('Contact phone').props.value).toBe(typed);
    await press('Save Draft');
    expect(screen.getAllByText(message)).toHaveLength(2);
    expect(saves()).toHaveLength(0);
  });

  it('is checked before a draft is saved', async () => {
    await open({ contact_phone: '919876543210' });
    await press('Save Draft');
    expect(screen.getAllByText(/Start a 12-digit/)).toHaveLength(2);
    expect(saves()).toHaveLength(0);
  });
});

describe('messages and steps', () => {
  it('takes back "saved" once something changes', async () => {
    await open();
    await press('Save Draft');
    expect(await screen.findByText('Host application draft saved.')).toBeTruthy();
    await type('Additional notes (optional)', 'Two rooms');
    expect(screen.queryByText('Host application draft saved.')).toBeNull();
  });

  it('ignores a position that arrives after the host has left Step 1', async () => {
    await open({ property_address: '' });
    let answer!: (value: unknown) => void;
    position.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await press('Use Current Location');
    await press('Continue');
    await act(async () =>
      answer({
        status: 'found',
        position: { latitude: 27.3111, longitude: 88.5971, accuracyMetres: 12 },
      }),
    );
    expect(lookups()).toHaveLength(0);
    await pressTab('Step 1: Host & Property Details');
    expect(field('Property address').props.value).toBe('');
  });

  it('moves screen-reader focus to each step once it is shown', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation();
    // Only a heading that is on screen has a handle.
    const handle = jest
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      .spyOn(require('react-native') as typeof import('react-native'), 'findNodeHandle')
      .mockImplementation((node) => (node ? 7 : null));
    await open();
    expect(focus).not.toHaveBeenCalled();
    await press('Continue');
    await press('Continue');
    await pressTab('Step 1: Host & Property Details');
    expect(focus).toHaveBeenCalledTimes(3);
    focus.mockRestore();
    handle.mockRestore();
  });

  it('keeps the message when the application turns out to be locked', async () => {
    await open();
    mockRequest.mockImplementation(async (_path: string, options?: { body?: object }) => {
      if (options?.body) throw new ApiError('APPLICATION_LOCKED', 'Application locked', 409);
      return { application: { ...SAVED, status: 'submitted' } };
    });
    await press('Save Draft');
    expect(await screen.findByText('Application locked')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save Draft' })).toBeNull();
  });

  it('shows a failed upload on the other steps too', async () => {
    await open();
    await pressTab('Step 2: Verification Documents');
    (DocumentPicker.getDocumentAsync as jest.Mock).mockRejectedValueOnce(new Error('no picker'));
    await press('Choose & upload file');
    const shown = (await screen.findByRole('alert')).props;
    expect(shown).toBeTruthy();
    await pressTab('Step 3: Review & Submit');
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('keeps the locality input while a full name is typed, and closes it on leaving', async () => {
    await open();
    await fireEvent(field('Locality / City'), 'focus');
    await type('Locality / City', 'Tadong');
    expect(field('Locality / City').props.value).toBe('Tadong');
    await fireEvent(field('Locality / City'), 'blur');
    expect(screen.getByTestId('locality-detected-bar')).toBeTruthy();
  });
});

describe('required fields and readiness', () => {
  it('marks the required fields and displays character counters', async () => {
    await open(null);
    for (const label of ['Legal full name', 'Contact phone', 'Property address']) {
      expect(field(label).props.accessibilityHint).toBe('Required');
    }
    expect(screen.getByText('0 / 500')).toBeTruthy();
    expect(screen.getByText('0 / 1000')).toBeTruthy();
    expect(field('Locality / City').props.accessibilityHint).toBeUndefined();
  });

  it('counts the same items in both places and nothing optional', async () => {
    await open(null);
    expect(screen.getByText('3 required left')).toBeTruthy();
    await type('Legal full name', 'Karma Bhutia');
    expect(screen.getByText('2 required left')).toBeTruthy();
    await type('Contact phone', '9876543210');
    expect(screen.getByText('1 required left')).toBeTruthy();
    await type('Property address', 'Old house, Tadong');
    expect(screen.getByText('Complete')).toBeTruthy();
    expect(screen.getByText('17 / 500')).toBeTruthy();

    await type('Locality / City', 'tad');
    await press('Select locality Tadong');
    await pressTab('Step 3: Review & Submit');
    expect(readiness().getByText('Optional locality: Tadong')).toBeTruthy();
    expect(readiness().queryByText('GPS')).toBeNull();
    expect(screen.getByText('3 of 4 ready')).toBeTruthy();
  });

  it('does not count a document that the reviewer turned down', async () => {
    await open({
      status: 'rejected',
      review_notes: 'The deed is unreadable.',
      documents: [{ ...DOCUMENT, status: 'rejected' }],
    });
    expect(screen.getByText('The deed is unreadable.')).toBeTruthy();
    await pressTab('Step 2: Verification Documents');
    expect(screen.getByText('1 uploaded')).toBeTruthy();
    expect(screen.getByText('Not accepted')).toBeTruthy();
    await pressTab('Step 3: Review & Submit');
    expect(readiness().getByLabelText('At least one document, still needed')).toBeTruthy();
    expect(readiness().getByLabelText('1. Draft, action needed')).toBeTruthy();
    await press('Resubmit application');
    expect(screen.getByText(/Upload at least one verification document/)).toBeTruthy();
    expect(saves()).toHaveLength(0);
  });
});

describe('locality', () => {
  it('searches the active localities and saves the id of the chosen one', async () => {
    await open();
    await fireEvent(field('Locality / City'), 'focus');
    expect(screen.getAllByRole('button', { name: /^Select locality/ })).toHaveLength(3);
    expect(screen.queryByText('Sikkim')).toBeNull();
    await type('Locality / City', 'maj');
    expect(screen.getAllByRole('button', { name: /^Select locality/ })).toHaveLength(1);
    await press('Select locality Majitar');
    expect(within(screen.getByTestId('locality-detected-bar')).getByText('Majitar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Select locality/ })).toBeNull();
    await press('Save Draft');
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]![1].body).toMatchObject({ action: 'draft', city_location_id: 'majitar' });
  });

  it('refuses to save text that is no listed locality until it is cleared', async () => {
    await open();
    await fireEvent(field('Locality / City'), 'focus');
    await type('Locality / City', 'Namchi');
    expect(screen.getByText('No listed locality matches.')).toBeTruthy();
    await fireEvent(field('Locality / City'), 'blur');
    expect(screen.getByText('Pick your locality from the list, or clear it.')).toBeTruthy();
    await press('Save Draft');
    expect(saves()).toHaveLength(0);
    await press('Clear locality');
    await press('Save Draft');
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]![1].body.city_location_id).toBeNull();
  });
});

describe('current location', () => {
  const unchanged = () => {
    expect(screen.queryByTestId('locality-detected-bar')).toBeNull();
    expect(field('Locality / City').props.value).toBe('');
    expect(field('Property address').props.value).toBe('Old house, Tadong');
    expect(screen.queryByTestId('host-location-card')).toBeNull();
  };

  it('shows a clear message when location permission is denied', async () => {
    position.mockResolvedValue({ status: 'denied' });
    await open();
    await detect();
    expect(screen.getByText(/Location permission was denied/)).toBeTruthy();
    expect(button('Use Current Location')).toBeTruthy();
    expect(lookups()).toHaveLength(0);
    unchanged();
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await press('Open Settings');
    expect(openSettings).toHaveBeenCalledTimes(1);
    openSettings.mockRestore();
    // Searching by hand still works, and clears the message.
    await type('Locality / City', 'maj');
    await press('Select locality Majitar');
    expect(screen.queryByText(/Location permission was denied/)).toBeNull();
  });

  it('says that Location Services are off', async () => {
    position.mockResolvedValue({ status: 'off' });
    await open();
    await detect();
    expect(screen.getByText(/Location Services are switched off/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open Settings' })).toBeNull();
    unchanged();
  });

  it('shows a clear message when location is unavailable', async () => {
    position.mockResolvedValue({ status: 'unavailable' });
    await open();
    await detect();
    expect(screen.getByText(/Location access was unavailable/)).toBeTruthy();
    expect(button('Use Current Location')).toBeTruthy();
    expect(lookups()).toHaveLength(0);
    unchanged();
  });

  it('finds the address although the permission dialog interrupted the session', async () => {
    at(12);
    await open({ property_address: '' });
    mockCredential.mockImplementation(() => {
      throw new Error('Session changed before request');
    });
    mockAuth.refreshSession.mockImplementationOnce(async () => {
      mockCredential.mockReturnValue('native-bearer-token');
      return mockUser;
    });
    await detect();
    expect(mockAuth.refreshSession).toHaveBeenCalledTimes(1);
    expect(field('Property address').props.value).toBe(ADDRESS);
  });

  it('keeps the form outside the localities in Sikkim, without a lookup', async () => {
    at(20, 28.6139, 77.209);
    await open();
    await detect();
    expect(
      screen.getByText(/current location isn’t near any locality we cover in Sikkim yet/),
    ).toBeTruthy();
    expect(lookups()).toHaveLength(0);
    unchanged();
  });

  it('handles very approximate (>25 km) location gracefully', async () => {
    at(30_000);
    await open();
    await detect();
    expect(screen.getByText(/approximate location/)).toBeTruthy();
    expect(lookups()).toHaveLength(0);
    unchanged();
  });

  it('fills only the locality for a vague (1.8 km) position', async () => {
    at(1800);
    await open({ property_address: '' });
    await detect();
    const bar = within(screen.getByTestId('locality-detected-bar'));
    expect(bar.getByText('Tadong')).toBeTruthy();
    expect(bar.getByText('Auto-detected')).toBeTruthy();
    expect(field('Property address').props.value).toBe('');
    expect(screen.getByText(/too approximate for a street address/)).toBeTruthy();
    const card = within(screen.getByTestId('host-location-card'));
    expect(card.getByText('~1.8 km accuracy')).toBeTruthy();
    expect(card.queryByText('Powered by Geoapify')).toBeNull();
    expect(card.getByRole('button', { name: 'Undo auto-fill' })).toBeTruthy();
  });

  it.each([
    ['GEO_TIMEOUT', 504, /Address lookup didn’t answer/, 2],
    ['GEO_UNAVAILABLE', 503, /Address lookup is unavailable right now/, 1],
  ])(
    'fills only the locality when the lookup fails with %s',
    async (code, status, reason, asked) => {
      at(20);
      reverse.mockRejectedValue(new ApiError(code, 'x', status));
      await open({ property_address: '' });
      await detect();
      expect(within(screen.getByTestId('locality-detected-bar')).getByText('Tadong')).toBeTruthy();
      expect(field('Property address').props.value).toBe('');
      expect(screen.getByText(reason)).toBeTruthy();
      expect(lookups()).toHaveLength(asked);
    },
  );

  it('recovers when only the first lookup times out', async () => {
    at(20);
    reverse.mockRejectedValueOnce(new ApiError('GEO_TIMEOUT', 'x', 504));
    await open({ property_address: '' });
    await detect();
    expect(field('Property address').props.value).toBe(ADDRESS);
  });

  it('fills both, shows the Auto-detected bar and Change action, and undoes both', async () => {
    at(12);
    await open({ property_address: '' });
    await detect();
    expect(lookups()[0]).toEqual([
      '/geo/reverse?lat=27.31110&lon=88.59710',
      expect.objectContaining({ bearer: 'native-bearer-token' }),
    ]);
    const bar = within(screen.getByTestId('locality-detected-bar'));
    expect(bar.getByText('Tadong')).toBeTruthy();
    expect(bar.getByText('Auto-detected')).toBeTruthy();
    expect(bar.getByRole('button', { name: 'Change locality' })).toBeTruthy();
    expect(screen.getByText('GPS detected: Tadong. Tap "Change" to search manually.')).toBeTruthy();

    expect(field('Property address').props.value).toBe(ADDRESS);
    expect(screen.getByText('Auto-filled')).toBeTruthy();

    const card = within(screen.getByTestId('host-location-card'));
    for (const text of ['Tadong', '~12 m accuracy', 'Powered by Geoapify', ADDRESS])
      expect(card.getByText(text)).toBeTruthy();

    // Tapping Change opens manual search
    await press('Change locality');
    expect(field('Locality / City').props.value).toBe('Tadong');

    await press('Undo auto-fill');
    expect(screen.queryByTestId('locality-detected-bar')).toBeNull();
    expect(field('Locality / City').props.value).toBe('');
    expect(field('Property address').props.value).toBe('');
    expect(screen.queryByTestId('host-location-card')).toBeNull();
  });

  it('keeps an address that the host had already entered', async () => {
    at(12);
    await open();
    await detect();
    expect(within(screen.getByTestId('locality-detected-bar')).getByText('Tadong')).toBeTruthy();
    expect(field('Property address').props.value).toBe('Old house, Tadong');
    expect(screen.getByText('Your street address was kept as you entered it.')).toBeTruthy();
    await press('Undo auto-fill');
    unchanged();
  });

  it('keeps an address that was edited by hand when it is undone', async () => {
    at(12);
    await open({ property_address: '' });
    await detect();
    await type('Property address', 'My own words, Tadong');
    expect(screen.queryByText('Auto-filled')).toBeNull();
    await press('Undo auto-fill');
    expect(field('Property address').props.value).toBe('My own words, Tadong');
    expect(screen.queryByTestId('locality-detected-bar')).toBeNull();
  });

  it('ignores a position that arrives after the address was edited', async () => {
    let answer!: (value: unknown) => void;
    position.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await open();
    await press('Use Current Location');
    expect(screen.getByText('Detecting...')).toBeTruthy();
    await type('Property address', 'Typed meanwhile');
    answer({
      status: 'found',
      position: { latitude: 27.3111, longitude: 88.5971, accuracyMetres: 9 },
    });
    await waitFor(() => expect(screen.queryByText('Detecting...')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(field('Property address').props.value).toBe('Typed meanwhile');
    expect(field('Locality / City').props.value).toBe('');
    expect(lookups()).toHaveLength(0);
  });
});

describe('documents and the read-only application', () => {
  it('explains masking on request, without any digits of a number', async () => {
    await open();
    await press('Continue');
    expect(screen.queryByText('XXXX')).toBeNull();
    await press('How to mask');
    expect(screen.getAllByText('XXXX')).toHaveLength(2);
    expect(screen.getByText('[visible]')).toBeTruthy();
    await press('How to mask');
    expect(screen.queryByText('XXXX')).toBeNull();
  });

  it('says so when document storage is unavailable, and keeps the details', async () => {
    await open();
    await press('Continue');
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///c/deed.pdf', mimeType: 'application/pdf', size: 8 }],
    });
    const answer = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation(async (path: string, options?: object) => {
      if (path === '/owner/documents/presign') throw new ApiError('STORAGE_UNAVAILABLE', 'x', 503);
      return answer(path, options);
    });
    await press('Choose & upload file');
    expect(await screen.findByText(/uploads are temporarily unavailable \(503\)/)).toBeTruthy();
    await pressTab('Step 1: Host & Property Details');
    expect(field('Legal full name').props.value).toBe('Karma Bhutia');
    await pressTab('Step 2: Verification Documents');
    expect(screen.getByText('0 uploaded')).toBeTruthy();
  });

  it('is read-only while it is in review', async () => {
    await open({ status: 'submitted', city_location_id: 'tadong', documents: [DOCUMENT] });
    expect(screen.getByText('Submitted')).toBeTruthy();
    expect(screen.getByText('Your application is with our review team')).toBeTruthy();
    expect(screen.getByText('4 of 4 ready')).toBeTruthy();
    expect(screen.getByText('Documents can’t be changed right now.')).toBeTruthy();
    for (const label of ['Legal full name', 'Contact phone', 'Property address'])
      expect(field(label).props.editable).toBe(false);
    expect(within(screen.getByTestId('locality-detected-bar')).getByText('Tadong')).toBeTruthy();
    for (const name of ['Save Draft', 'Choose & upload file', 'Use Current Location'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(button('Submit application')).toBeDisabled();
  });

  it('shows the feedback for more information once, with the exact status', async () => {
    await open({ status: 'needs_info', review_notes: 'Send a clearer bill.' });
    expect(screen.getByText('Action Needed')).toBeTruthy();
    expect(screen.getByText('Send a clearer bill.')).toBeTruthy();
    await pressTab('Step 3: Review & Submit');
    expect(button('Resubmit application')).toBeTruthy();
  });
});
