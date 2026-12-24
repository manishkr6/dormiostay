import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HostApplicationSection } from '../components/host-application-section';
import { ApiError } from '../lib/api-client';
import { cleanPhoneInput, contactPhoneError } from '../lib/contact-phone';
import { readDevicePosition } from '../lib/device-location';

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

const mockAuth = {
  user: { id: 'owner-1', role: 'owner', email_verified: true },
  sessionGeneration: 1,
  credentialForUser: () => 'native-bearer-token',
  refreshSession: async () => mockAuth.user,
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
  application = null;
  reverse = jest.fn(async () => ({
    result: { formatted: ADDRESS, suburb: 'Tadong', city: 'Gangtok', country_code: 'in' },
  }));
  position.mockImplementation(jest.requireActual('../lib/device-location').readDevicePosition);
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
  await screen.findByText('Host & property details');
}
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, text: string) => fireEvent.changeText(field(label), text);
const readiness = () => within(screen.getByTestId('host-readiness'));
const detect = async () => {
  await press('Use current location');
  await waitFor(() => expect(screen.queryByText('Detecting location...')).toBeNull());
};
/** The order of these in the rendered screen. */
const order = (...markers: string[]) => {
  const tree = JSON.stringify(screen.toJSON());
  return markers.map((marker) => tree.indexOf(marker));
};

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
    expect(readiness().getByLabelText('Contact phone, still needed')).toBeTruthy();
    await type('Contact phone', '+91 98765 43210');
    expect(screen.queryByText(/at least 10 digits/)).toBeNull();
    expect(readiness().getByLabelText('Contact phone, done')).toBeTruthy();
  });

  it('is checked before a draft is saved', async () => {
    await open({ contact_phone: '919876543210' });
    await press('Save draft');
    expect(screen.getAllByText(/Start a 12-digit/)).toHaveLength(2);
    expect(saves()).toHaveLength(0);
  });
});

describe('required fields and readiness', () => {
  it('marks exactly the three required fields', async () => {
    await open(null);
    expect(screen.getAllByText(/ \*$/).map((node) => within(node).getByText(' *'))).toHaveLength(3);
    for (const label of ['Legal full name', 'Contact phone', 'Property address']) {
      expect(screen.getByText(`${label} *`)).toBeTruthy();
      expect(field(label).props.accessibilityHint).toBe('Required');
    }
    expect(field('Locality / City').props.accessibilityHint).toBeUndefined();
  });

  it('counts the same items in both places and nothing optional', async () => {
    await open(null);
    expect(screen.getByText('3 required left')).toBeTruthy();
    expect(screen.getByText('0 of 4 ready')).toBeTruthy();
    await type('Legal full name', 'Karma Bhutia');
    expect(screen.getByText('2 required left')).toBeTruthy();
    await type('Contact phone', '9876543210');
    expect(screen.getByText('1 required left')).toBeTruthy();
    await type('Property address', 'Old house, Tadong');
    expect(screen.getByText('Complete')).toBeTruthy();
    expect(screen.getByLabelText('Step 01 complete')).toBeTruthy();
    expect(screen.getByText('3 of 4 ready')).toBeTruthy();
    expect(screen.getByText('17 / 500 characters')).toBeTruthy();
    expect(readiness().queryByText(/Optional locality/)).toBeNull();

    await type('Locality / City', 'tad');
    await press('Select locality Tadong');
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
    expect(screen.getByText('1 uploaded')).toBeTruthy();
    expect(screen.getByText('Not accepted')).toBeTruthy();
    expect(readiness().getByLabelText('At least one document, still needed')).toBeTruthy();
    expect(readiness().getByLabelText('1. Draft, action needed')).toBeTruthy();
    await press('Resubmit application');
    expect(screen.getByText(/Upload at least one verification document/)).toBeTruthy();
    expect(saves()).toHaveLength(0);
  });

  it('has its only actions after the documents, and a link that scrolls to those', async () => {
    await open();
    const [details, documents, card, submit, save] = order(
      'Host & property details',
      'Stored privately',
      'host-readiness',
      '"Submit application"',
      '"Save draft"',
    );
    expect(details).toBeLessThan(documents!);
    expect(documents).toBeLessThan(card!);
    expect(card).toBeLessThan(submit!);
    expect(submit).toBeLessThan(save!);
    await fireEvent.press(screen.getByRole('link', { name: 'Next: Verification documents' }));
    expect(scrollTo).toHaveBeenCalledTimes(1);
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
    expect(field('Locality / City').props.value).toBe('Majitar');
    expect(screen.queryByRole('button', { name: /^Select locality/ })).toBeNull();
    await press('Save draft');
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
    await press('Save draft');
    expect(saves()).toHaveLength(0);
    await press('Clear locality');
    await press('Save draft');
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]![1].body.city_location_id).toBeNull();
  });
});

describe('current location', () => {
  const unchanged = () => {
    expect(field('Locality / City').props.value).toBe('');
    expect(field('Property address').props.value).toBe('Old house, Tadong');
    expect(screen.queryByTestId('host-location-card')).toBeNull();
  };

  it('says that this build has no device GPS, and invents nothing', async () => {
    await open();
    await detect();
    expect(
      screen.getByText(/Device GPS isn’t enabled in this version of the app yet/),
    ).toBeTruthy();
    expect(button('Use current location')).toBeTruthy();
    expect(lookups()).toHaveLength(0);
    unchanged();
  });

  it.each(['denied', 'unavailable'])('keeps the form when the position is %s', async (status) => {
    position.mockResolvedValue({ status });
    await open();
    await detect();
    expect(screen.getByText(/Location access was blocked or unavailable/)).toBeTruthy();
    expect(button('Use current location')).toBeTruthy();
    unchanged();
  });

  it('keeps the form outside the localities, without a lookup', async () => {
    at(20, 28.6139, 77.209);
    await open();
    await detect();
    expect(
      screen.getByText(/current location isn’t near any locality we cover in Sikkim yet/),
    ).toBeTruthy();
    expect(lookups()).toHaveLength(0);
    unchanged();
  });

  it('fills only the locality for a vague position', async () => {
    at(1800);
    await open();
    await detect();
    expect(field('Locality / City').props.value).toBe('Tadong');
    expect(field('Property address').props.value).toBe('Old house, Tadong');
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
      await open();
      await detect();
      expect(field('Locality / City').props.value).toBe('Tadong');
      expect(field('Property address').props.value).toBe('Old house, Tadong');
      expect(screen.getByText(reason)).toBeTruthy();
      expect(lookups()).toHaveLength(asked);
    },
  );

  it('recovers when only the first lookup times out', async () => {
    at(20);
    reverse.mockRejectedValueOnce(new ApiError('GEO_TIMEOUT', 'x', 504));
    await open();
    await detect();
    expect(field('Property address').props.value).toBe(ADDRESS);
  });

  it('fills both, shows the card under the address, and undoes both', async () => {
    at(12);
    await open();
    await detect();
    expect(lookups()[0]).toEqual([
      '/geo/reverse?lat=27.31110&lon=88.59710',
      expect.objectContaining({ bearer: 'native-bearer-token' }),
    ]);
    expect(field('Locality / City').props.value).toBe('Tadong');
    expect(field('Property address').props.value).toBe(ADDRESS);
    expect(screen.getByText('Auto-filled')).toBeTruthy();
    expect(readiness().getByText('GPS')).toBeTruthy();
    const card = within(screen.getByTestId('host-location-card'));
    for (const text of ['Tadong', '~12 m accuracy', 'Powered by Geoapify', ADDRESS])
      expect(card.getByText(text)).toBeTruthy();
    const [address, place, notes] = order(
      '"accessibilityLabel":"Property address"',
      'host-location-card',
      '"accessibilityLabel":"Additional notes (optional)"',
    );
    expect(address).toBeLessThan(place!);
    expect(place).toBeLessThan(notes!);
    await press('Undo auto-fill');
    unchanged();
  });

  it('keeps an address that was edited by hand when it is undone', async () => {
    at(12);
    await open();
    await detect();
    await type('Property address', 'My own words, Tadong');
    expect(screen.queryByText('Auto-filled')).toBeNull();
    await press('Undo auto-fill');
    expect(field('Property address').props.value).toBe('My own words, Tadong');
    expect(field('Locality / City').props.value).toBe('');
  });

  it('ignores a position that arrives after the address was edited', async () => {
    let answer!: (value: unknown) => void;
    position.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await open();
    await press('Use current location');
    expect(screen.getByText('Detecting location...')).toBeTruthy();
    await type('Property address', 'Typed meanwhile');
    answer({
      status: 'found',
      position: { latitude: 27.3111, longitude: 88.5971, accuracyMetres: 9 },
    });
    await waitFor(() => expect(screen.queryByText('Detecting location...')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(field('Property address').props.value).toBe('Typed meanwhile');
    expect(field('Locality / City').props.value).toBe('');
    expect(lookups()).toHaveLength(0);
  });
});

describe('documents and the read-only application', () => {
  it('explains masking on request, without any digits of a number', async () => {
    await open();
    expect(screen.queryByText('XXXX')).toBeNull();
    await press('How to mask');
    expect(screen.getAllByText('XXXX')).toHaveLength(2);
    expect(screen.getByText('[visible]')).toBeTruthy();
    await press('How to mask');
    expect(screen.queryByText('XXXX')).toBeNull();
  });

  it('says so when document storage is unavailable, and keeps the details', async () => {
    await open();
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
    expect(field('Legal full name').props.value).toBe('Karma Bhutia');
    expect(screen.getByText('0 uploaded')).toBeTruthy();
  });

  it('is read-only while it is in review', async () => {
    await open({ status: 'submitted', city_location_id: 'tadong', documents: [DOCUMENT] });
    expect(screen.getAllByText('Submitted for review')).toHaveLength(1);
    expect(screen.getByText('Your application is with our review team')).toBeTruthy();
    expect(screen.getByText('4 of 4 ready')).toBeTruthy();
    expect(screen.getByText('Documents can’t be changed right now.')).toBeTruthy();
    for (const label of ['Legal full name', 'Contact phone', 'Locality / City', 'Property address'])
      expect(field(label).props.editable).toBe(false);
    for (const name of ['Save draft', 'Choose & upload file', 'Use current location'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(button('Submit application')).toBeDisabled();
  });

  it('shows the feedback for more information once, with the exact status', async () => {
    await open({ status: 'needs_info', review_notes: 'Send a clearer bill.' });
    expect(screen.getAllByText('More information requested')).toHaveLength(1);
    expect(screen.getByText('Send a clearer bill.')).toBeTruthy();
    expect(button('Resubmit application')).toBeTruthy();
  });
});
