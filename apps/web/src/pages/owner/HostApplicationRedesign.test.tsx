import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/ui/toast';
import { clearCsrfToken } from '../../lib/api-client';
import { localityNamed, nearestLocality } from '../../lib/nearest-locality';
import type { PublicLocation } from '../../lib/master-data-api';
import { HostApplicationPage } from './HostApplicationPage';

vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => undefined,
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 'owner-1', role: 'owner', email_verified: true },
  }),
}));

// Synthetic places: only their distances from each other matter.
const place = (id: string, latitude: number | null, longitude: number | null): PublicLocation => ({
  id,
  name: `Place ${id}`,
  type: 'neighbourhood',
  parent_id: null,
  latitude,
  longitude,
  aliases: [],
  display_order: 1,
});
const NEAR = place('near', 10, 10);
const FAR = place('far', 10.1, 10.1);
const UNPLACED = place('unplaced', null, null);

const server = {
  locations: [] as PublicLocation[],
  application: null as Record<string, unknown> | null,
  presign: 503,
  reverse: null as Response | Promise<Response> | Response[] | null,
  lookups: [] as string[],
  posts: [] as { path: string; body: Record<string, unknown> }[],
};
const DOCUMENT = {
  id: 'doc-1',
  doc_type: 'property_proof',
  content_type: 'application/pdf',
  size_bytes: 2_621_440,
  status: 'uploaded',
  created_at: '2026-12-11T00:00:00Z',
};
const application = (status: string, extra: Record<string, unknown> = {}) => ({
  id: 'app-1',
  status,
  legal_name: 'Synthetic Owner',
  business_name: null,
  contact_phone: '+91 98000 00045',
  property_address: '1 Synthetic Road',
  city_location_id: null,
  notes: null,
  review_notes: null,
  documents: [DOCUMENT],
  ...extra,
});

const ADDRESS = '7 Synthetic Lane, Place near, Synthetic City - 737101, India';
const found = (change: Record<string, unknown> = {}) =>
  Response.json({
    result: {
      formatted: ADDRESS,
      address_line1: '7 Synthetic Lane',
      suburb: 'Place near',
      city: 'Synthetic City',
      country_code: 'in',
      lat: 10,
      lon: 10,
      place_id: null,
      attribution: null,
      ...change,
    },
  });
const failed = (status: number, code: string) =>
  Response.json({ error: { code, message: 'x', fields: {} } }, { status });

type Success = (position: { coords: Partial<GeolocationCoordinates> }) => void;
let locate: { success: Success; failure: () => void }[] = [];
const answer = (index: number, latitude: number, longitude: number, accuracy = 40) =>
  act(async () => locate[index]!.success({ coords: { latitude, longitude, accuracy } }));

beforeEach(() => {
  clearCsrfToken();
  Object.assign(server, {
    locations: [FAR, UNPLACED, NEAR],
    application: null,
    presign: 503,
    reverse: null,
    lookups: [],
    posts: [],
  });
  locate = [];
  vi.stubGlobal('navigator', {
    ...window.navigator,
    userAgent: window.navigator.userAgent,
    geolocation: {
      getCurrentPosition: (success: Success, failure: () => void) =>
        locate.push({ success, failure }),
    },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).replace(/^.*\/api\/v1/, '');
      if (path === '/auth/csrf') return Response.json({ token: 'csrf' });
      if (path.startsWith('/geo/reverse')) {
        server.lookups.push(path);
        const reply = await (Array.isArray(server.reverse)
          ? server.reverse.shift()
          : server.reverse);
        return reply?.clone() ?? found();
      }
      if (path === '/locations') return Response.json({ items: server.locations });
      if (init?.method === 'POST')
        server.posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      if (path === '/owner/application')
        return Response.json(
          init?.method === 'POST' ? application('draft') : { application: server.application },
        );
      return Response.json(
        { error: { code: 'STORAGE_UNAVAILABLE', message: 'x', fields: {} } },
        { status: server.presign },
      );
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function open() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <MemoryRouter>
          <HostApplicationPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Host verification application' });
  await waitFor(() => expect(button('Use current location') ?? document.body).toBeEnabled());
}
const button = (name: string) => screen.queryByRole('button', { name });
const locality = () => screen.getByRole('combobox', { name: 'Locality / City' });
const phone = () => screen.getByLabelText(/Contact phone/);
const useLocation = () => userEvent.click(button('Use current location')!);
const pickLocality = async (name: string) => {
  await userEvent.click(locality());
  await userEvent.click(screen.getByRole('option', { name }));
};
async function fillDetails() {
  await userEvent.type(screen.getByLabelText(/Legal full name/), 'Synthetic Owner');
  await userEvent.type(phone(), '9800000045');
  await userEvent.type(screen.getByLabelText(/Property address/), '1 Synthetic Road');
}

describe('contact phone', () => {
  it('refuses letters, whether typed or pasted', async () => {
    await open();
    await userEvent.type(phone(), 'safaf');
    expect(phone()).toHaveValue('');
    await userEvent.click(phone());
    await userEvent.paste('safaf');
    expect(phone()).toHaveValue('');
    await userEvent.paste('Call: +91 98765 43210 (Karma)');
    expect((phone() as HTMLInputElement).value.trim()).toBe('+91 98765 43210');
    expect(phone()).toHaveAttribute('type', 'tel');
    expect(phone()).toHaveAttribute('inputmode', 'tel');
    expect(phone()).toHaveAttribute('autocomplete', 'tel');
  });

  it('keeps the caret in place when a letter is refused inside the number', async () => {
    await open();
    await userEvent.type(phone(), '9876543210');
    await userEvent.type(phone(), 'x5', { initialSelectionStart: 3, initialSelectionEnd: 3 });
    expect(phone()).toHaveValue('98756543210');
  });

  it.each(['+91 98765 43210', '9876543210', '+91-98765-43210'])('accepts %s', async (number) => {
    await open();
    await userEvent.type(phone(), number);
    await userEvent.tab();
    expect(phone()).toHaveValue(number);
    expect(phone()).not.toHaveAttribute('aria-invalid');
    expect(screen.getByText('1 of 4 steps')).toBeVisible();
  });

  it.each([
    ['98765', /at least 10 digits/],
    ['1234567890123456', /too long/],
    // The server takes this for an Aadhaar number.
    ['919876543210', /Start a 12-digit .* with \+91/],
  ])('points out %s on leaving the field, and does not save it', async (number, message) => {
    await open();
    await fillDetails();
    await userEvent.clear(phone());
    await userEvent.type(phone(), number);
    await userEvent.tab();
    expect(phone()).toHaveAccessibleDescription(message);
    expect(phone()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('2 of 4 steps')).toBeVisible();
    await userEvent.click(button('Save draft')!);
    expect(server.posts).toEqual([]);
  });

  it('asks for a missing number only on saving', async () => {
    await open();
    await userEvent.click(phone());
    await userEvent.tab();
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(button('Submit application')!);
    expect(phone()).toHaveAccessibleDescription('Enter a contact phone number.');
  });
});

describe('required fields', () => {
  it('marks exactly what the server requires, without blocking the browser form', async () => {
    await open();
    for (const label of [/Legal full name/, /Contact phone/, /Property address/]) {
      const field = screen.getByLabelText(label);
      expect(field).toHaveAttribute('aria-required', 'true');
      expect(field).not.toHaveAttribute('required');
      expect(within(field.closest<HTMLElement>('.field')!).getByText('*')).toHaveAttribute(
        'aria-hidden',
        'true',
      );
    }
    // The fourth required item is a document, so its card is marked as well.
    const documents = screen.getByRole('heading', { name: 'Verification documents' });
    expect(within(documents).getByText('*')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getAllByText('*')).toHaveLength(4);
    expect(screen.getByLabelText(/^Property address/)).toHaveAccessibleDescription(
      'Never enter full ID numbers here.',
    );
    for (const label of ['PG / Hostel name (optional)', 'Additional notes (optional)'])
      expect(screen.getByLabelText(label)).not.toHaveAttribute('aria-required');
    expect(locality()).not.toHaveAttribute('aria-required');
  });
});

describe('locality search', () => {
  it('works from the keyboard and saves the id of the locality', async () => {
    await open();
    await fillDetails();
    await userEvent.type(locality(), 'place');
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(3);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}');
    const last = screen.getByRole('option', { name: 'Place near' });
    expect(locality()).toHaveAttribute('aria-activedescendant', last.id);
    await userEvent.keyboard('{Enter}');
    expect(locality()).toHaveValue('Place near');
    expect(locality()).toHaveAttribute('aria-expanded', 'false');
    // Enter chose the option. It did not submit the form.
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(button('Save draft')!);
    await waitFor(() => expect(server.posts).toHaveLength(1));
    expect(server.posts[0]!.body).toMatchObject({ city_location_id: 'near' });
  });

  it('accepts a name typed in full, closes on Escape, and can be cleared', async () => {
    await open();
    await userEvent.type(locality(), 'place FAR');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(locality()).not.toHaveAttribute('aria-invalid');
    expect(screen.getByText('Locality: Place far')).toBeVisible();
    await userEvent.click(button('Clear locality')!);
    expect(locality()).toHaveValue('');
    expect(locality()).toHaveFocus();
    expect(screen.queryByText(/Locality: Place/)).toBeNull();
  });

  it('never drops or sends text that matches no locality', async () => {
    await open();
    await fillDetails();
    await userEvent.type(locality(), 'Nowhere');
    expect(screen.getByText('No listed locality matches.')).toBeVisible();
    await userEvent.tab();
    expect(locality()).toHaveAccessibleDescription(/Pick your locality from the list/);
    await userEvent.click(button('Save draft')!);
    expect(server.posts).toEqual([]);
  });
});

describe('current location', () => {
  const address = () => screen.getByLabelText(/Property address/);

  it('fills the locality and the address, and Undo restores both', async () => {
    await open();
    await pickLocality('Place far');
    await userEvent.type(address(), 'My own address');
    await useLocation();
    expect(screen.getByText('Detecting location...')).toBeVisible();
    expect(locality()).toHaveValue('Place far');
    await answer(0, 10.0010049, 10.001);
    expect(locality()).toHaveValue('Place near');
    expect(address()).toHaveValue(ADDRESS);
    expect(server.lookups).toEqual(['/geo/reverse?lat=10.00100&lon=10.00100']);
    expect(screen.getByText('Auto-filled')).toBeVisible();
    expect(screen.getByText('~40 m accuracy')).toBeVisible();
    // The card follows the address, and its attribution is not part of the address.
    const attribution = screen.getByText('Powered by Geoapify');
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(address().compareDocumentPosition(attribution) & follows).toBeTruthy();
    const notesField = screen.getByLabelText('Additional notes (optional)');
    expect(attribution.compareDocumentPosition(notesField) & follows).toBeTruthy();
    expect(screen.getByText('GPS')).toBeVisible();
    expect(
      screen.getByText(
        'Please verify the building landmark — indoor or hillside GPS can drift slightly.',
      ),
    ).toBeVisible();

    // Undo goes back to what the host had, not to the first detection.
    server.reverse = found({ formatted: '9 Other Lane, Place far, India' });
    await userEvent.click(button('Re-detect')!);
    await answer(1, 10.1, 10.1);
    expect(address()).toHaveValue('9 Other Lane, Place far, India');
    await userEvent.click(button('Undo auto-fill')!);
    expect(locality()).toHaveValue('Place far');
    expect(locality()).toHaveFocus();
    expect(address()).toHaveValue('My own address');
    expect(screen.queryByText('Auto-filled')).toBeNull();
    expect(screen.queryByText('GPS')).toBeNull();
  });

  it('saves the filled values with the id of the locality', async () => {
    await open();
    await fillDetails();
    await useLocation();
    await answer(0, 10, 10);
    await userEvent.click(button('Save draft')!);
    await waitFor(() => expect(server.posts).toHaveLength(1));
    expect(server.posts[0]!.body).toMatchObject({
      city_location_id: 'near',
      property_address: ADDRESS,
    });
  });

  it('drops the Auto-filled mark on an edit, which Undo then keeps', async () => {
    await open();
    await useLocation();
    await answer(0, 10, 10);
    await userEvent.type(address(), ', blue gate');
    expect(screen.queryByText('Auto-filled')).toBeNull();
    await userEvent.click(button('Undo auto-fill')!);
    expect(address()).toHaveValue(`${ADDRESS}, blue gate`);
    expect(locality()).toHaveValue('');
  });

  it('cuts a long address between words', async () => {
    server.reverse = found({ formatted: 'Lane '.repeat(140) });
    await open();
    await useLocation();
    await answer(0, 10, 10);
    const value = (address() as HTMLTextAreaElement).value;
    expect(value.length).toBeLessThanOrEqual(500);
    expect(value).toMatch(/Lane$/);
  });

  it.each([
    ['is unavailable', 503, 'GEO_UNAVAILABLE', /unavailable right now/],
    ['times out', 504, 'GEO_TIMEOUT', /didn’t answer/],
    ['is used too often', 429, 'RATE_LIMIT_EXCEEDED', /Wait a minute/],
  ])('fills only the locality when the lookup %s', async (_name, status, code, message) => {
    server.reverse = failed(status, code);
    await open();
    await userEvent.type(address(), 'My own address');
    await useLocation();
    await answer(0, 10, 10);
    await waitFor(() => expect(locality()).toHaveValue('Place near'));
    expect(address()).toHaveValue('My own address');
    expect(screen.getByText(message)).toHaveTextContent(/Only your locality was filled in/);
    expect(screen.queryByText('Auto-filled')).toBeNull();
  });

  it('asks once more after a timeout, and only then', async () => {
    server.reverse = [failed(504, 'GEO_TIMEOUT'), found()];
    await open();
    await useLocation();
    await answer(0, 10, 10);
    await waitFor(() => expect(address()).toHaveValue(ADDRESS));
    expect(server.lookups).toHaveLength(2);

    server.reverse = failed(503, 'GEO_UNAVAILABLE');
    await userEvent.click(button('Re-detect')!);
    await answer(1, 10, 10);
    expect(await screen.findByText(/unavailable right now/)).toBeVisible();
    expect(server.lookups).toHaveLength(3);
    // The address of the first detection is not left behind for the second.
    expect(address()).toHaveValue('');
  });

  it('does not guess a street from an approximate position', async () => {
    await open();
    await useLocation();
    await answer(0, 10, 10, 4000);
    expect(locality()).toHaveValue('Place near');
    expect(address()).toHaveValue('');
    expect(screen.getByText(/too approximate for a street address/)).toBeVisible();
  });

  it('uses the name of the place when the locality has no coordinates', async () => {
    server.locations = [UNPLACED, { ...NEAR, latitude: null, aliases: ['Old  Near'] }];
    server.reverse = found({ suburb: null, city: 'old near' });
    await open();
    await useLocation();
    await answer(0, 10, 10);
    expect(locality()).toHaveValue('Place near');
    expect(address()).toHaveValue(ADDRESS);
  });

  it.each([
    ['names no listed locality', found, { suburb: 'Place nearby', city: null }],
    ['is in another country', found, { country_code: 'np' }],
  ])('changes nothing when the address %s', async (_name, reply, change) => {
    server.locations = [UNPLACED, { ...NEAR, latitude: null }];
    server.reverse = reply(change);
    await open();
    await useLocation();
    await answer(0, 10, 10);
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn’t match your location/);
    expect(locality()).toHaveValue('');
    expect(address()).toHaveValue('');
  });

  it('says so when neither coordinates nor the lookup can help', async () => {
    server.locations = [UNPLACED, { ...NEAR, latitude: null }];
    server.reverse = failed(503, 'GEO_UNAVAILABLE');
    await open();
    await useLocation();
    await answer(0, 10, 10);
    expect(screen.getByRole('alert')).toHaveTextContent(/lookup is unavailable right now/);
    expect(button('Use current location')).toBeEnabled();
  });

  it.each([
    ['outside the places we cover', 40, 40, 40, /isn’t near any locality we cover in Sikkim/],
    ['too vague', 10, 10, 60_000, /very rough location/],
  ])(
    'changes nothing, and sends no position, when it is %s',
    async (_name, latitude, longitude, accuracy, message) => {
      server.locations = [FAR, NEAR];
      await open();
      await pickLocality('Place far');
      await userEvent.type(address(), 'My own address');
      await useLocation();
      await answer(0, latitude, longitude, accuracy);
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(locality()).toHaveValue('Place far');
      expect(address()).toHaveValue('My own address');
      expect(server.lookups).toEqual([]);
    },
  );

  it('keeps everything and explains what to do when access is refused', async () => {
    await open();
    await pickLocality('Place far');
    await userEvent.type(address(), 'My own address');
    await useLocation();
    await act(async () => locate[0]!.failure());
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Location access was blocked or unavailable. Please pick your locality from the list and enter your street address manually.',
    );
    expect(locality()).toHaveValue('Place far');
    expect(address()).toHaveValue('My own address');
    expect(server.lookups).toEqual([]);
  });

  it('ignores an answer that arrives after an edit by hand', async () => {
    await open();
    await useLocation();
    await pickLocality('Place far');
    await answer(0, 10, 10);
    expect(server.lookups).toEqual([]);

    let reply!: (response: Response) => void;
    server.reverse = new Promise((resolve) => (reply = resolve));
    await useLocation();
    await answer(1, 10, 10);
    expect(server.lookups).toHaveLength(1);
    await userEvent.type(address(), 'Mine');
    await act(async () => reply(found()));
    expect(address()).toHaveValue('Mine');
    expect(locality()).toHaveValue('Place far');
    expect(screen.queryByText('GPS')).toBeNull();
    expect(screen.queryByText('Detecting location...')).toBeNull();
  });
});

describe('matching a locality', () => {
  it('goes by distance, up to the limit', () => {
    expect(nearestLocality(10.001, 10.001, [FAR, UNPLACED, NEAR])).toBe(NEAR);
    expect(nearestLocality(11, 11, [FAR, UNPLACED, NEAR])).toBeNull();
  });

  it('prefers the neighbourhood in the centre and the city away from it', () => {
    const city = { ...place('city', 10, 10.0005), type: 'city' as const };
    const centre = place('centre', 10, 10);
    expect(nearestLocality(10, 10.0005, [city, centre])).toBe(centre);
    expect(nearestLocality(9.97, 10, [city, centre])).toBe(city);
    // A neighbourhood out of town still wins over the city.
    expect(nearestLocality(10.08, 10.08, [city, centre, FAR])).toBe(FAR);
  });

  it('goes by exact name or alias only', () => {
    const aliased = { ...NEAR, aliases: ['5th Mile'] };
    expect(localityNamed([null, ' 5TH  mile '], [FAR, aliased])).toBe(aliased);
    expect(localityNamed(['Place', 'Place near me', ''], [FAR, aliased])).toBeNull();
  });
});

describe('documents', () => {
  it('uploads a dropped file, and says so plainly when storage is not configured', async () => {
    server.application = application('draft', { documents: [] });
    await open();
    const zone = screen.getByText('Drop your file here or click to browse').closest('label')!;
    const file = new File(['%PDF-1.4'], 'lease.pdf', { type: 'application/pdf' });
    const drop = createEvent.drop(zone, { dataTransfer: { files: [file] } });
    fireEvent(zone, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /temporarily unavailable \(503\).*form entries are still here, and any previously saved details are safe/,
    );
    expect(server.posts).toEqual([
      {
        path: '/owner/documents/presign',
        body: { doc_type: 'property_proof', content_type: 'application/pdf', size: file.size },
      },
    ]);
    fireEvent.drop(zone, { dataTransfer: { files: [file, file] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Upload one file at a time.');
    expect(server.posts).toHaveLength(1);
  });

  it('lists documents by type, format and size', async () => {
    server.application = application('draft');
    await open();
    const list = screen.getByRole('list', { name: 'Uploaded verification documents' });
    expect(list).toHaveTextContent('PDFProperty ownership / lease proof2.5 MBUploaded');
    expect(screen.getByText('1 uploaded')).toBeVisible();
  });

  it('does not count a document that was turned down', async () => {
    server.application = application('rejected', {
      documents: [{ ...DOCUMENT, status: 'rejected' }],
    });
    await open();
    expect(screen.getByText('3 of 4 steps')).toBeVisible();
    await userEvent.click(button('Resubmit application')!);
    expect(screen.getByRole('alert')).toHaveTextContent(/Upload at least one/);
    expect(server.posts).toEqual([]);
  });
});

describe('readiness and actions', () => {
  it('follows the form, and offers each action once', async () => {
    await open();
    expect(screen.getByText('0 of 4 steps')).toBeVisible();
    expect(screen.getByText('3 required left')).toBeVisible();
    await fillDetails();
    expect(screen.getByText('3 of 4 steps')).toBeVisible();
    expect(screen.getByText('Complete')).toBeVisible();
    // The optional locality is not one of the counted rows.
    await pickLocality('Place far');
    const rows = within(screen.getByRole('list', { name: 'Required to submit' }));
    expect(rows.getAllByRole('listitem')).toHaveLength(4);
    expect(rows.getAllByText('(done)')).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Save draft' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Submit application' })).toHaveLength(1);
    await userEvent.click(button('Save draft')!);
    await waitFor(() => expect(server.posts).toHaveLength(1));
    expect(server.posts[0]!.body).toEqual({
      action: 'draft',
      legal_name: 'Synthetic Owner',
      business_name: null,
      contact_phone: '9800000045',
      property_address: '1 Synthetic Road',
      city_location_id: 'far',
      notes: null,
    });
  });

  it.each([
    ['needs_info', 'Needs infoAction needed'],
    ['rejected', 'RejectedAction needed'],
    ['draft', 'ApprovedPending review'],
  ])('has three steps and marks what %s needs', async (status, thirdStep) => {
    server.application = application(status, { review_notes: 'Clearer photo, please.' });
    await open();
    const tracker = screen.getByRole('list', { name: 'Application status tracker' });
    const steps = within(tracker).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[0]).toHaveAttribute('aria-current', 'step');
    expect(steps[0]!.textContent).toBe('DraftCompleted');
    expect(steps[2]!.textContent).toBe(thirdStep);
    // A corrected draft still shows why it came back.
    expect(screen.getByText('Clearer photo, please.')).toBeVisible();
  });

  it('is read-only while the application is reviewed', async () => {
    server.application = application('submitted');
    await open();
    expect(screen.getByText('Submitted for review')).toBeVisible();
    expect(screen.getByText('Your application is with our review team')).toBeVisible();
    expect(screen.getByText('Synthetic Owner')).toBeVisible();
    expect(screen.getByText('1 Synthetic Road')).toBeVisible();
    for (const label of [/Legal full name/, /Contact phone/, 'Locality / City', /Property address/])
      expect(screen.queryByLabelText(label)).toBeNull();
    expect(button('Submit application')).toBeDisabled();
    expect(button('Save draft')).toBeNull();
    expect(button('Use current location')).toBeNull();
    expect(screen.queryByLabelText(/Choose & upload file/)).toBeNull();
  });

  it('leads from the details to the documents', async () => {
    await open();
    await userEvent.click(screen.getByRole('link', { name: 'Next: Verification documents' }));
    expect(screen.getByRole('heading', { name: 'Verification documents' })).toHaveFocus();
  });
});
