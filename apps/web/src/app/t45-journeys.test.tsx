// T-45 journeys across features, over the real router, guards, auth provider and API client.
// JSDOM only: layout, real cookies, focus order in a browser and screen readers need the live pass.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { istDateInput, istTimeInput } from '../../../visits';
import {
  apiError,
  DAY,
  json,
  makeUser,
  OWNER,
  PROPERTY,
  ROOM,
  settle,
  signOut,
  TENANT,
  TENANT_2,
  uuid,
  VisitServer,
  type Call,
} from '../test-utils/visit-harness';
import { Providers } from './providers';
import { AppRoutes } from './router';

const ADMIN = makeUser(uuid(8, 1), 'admin');
const PASSWORD = 'synthetic-only-Pass#1';
const CATEGORY = uuid(7, 1);
const APPLICATION = uuid(9, 1);
const REPORT = uuid(9, 2);
const NOW = '2026-12-23T06:00:00.000000Z';

const card = {
  id: PROPERTY,
  name: 'Hill View PG',
  slug: 'hill-view',
  category_id: CATEGORY,
  category_name: 'PG',
  gender_policy: 'coed',
  verification_status: 'verified',
  published_at: NOW,
  updated_at: NOW,
  last_availability_update_at: NOW,
  starting_monthly_rent: 6500,
  matching_available_beds: 2,
  total_available_beds: 2,
  sharing_types: ['double'],
  location: null,
  cover_image: null,
  amenities: [],
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
};

/** Adds the features around visits to the T-30 stand-in. */
class JourneyServer extends VisitServer {
  /** Whom each email address belongs to, so that sign-in works through the real form. */
  accounts = new Map([TENANT, TENANT_2, OWNER, ADMIN].map((user) => [user.email, user]));
  saved = new Map<string, Set<string>>();
  application: Record<string, unknown> | null = null;
  listing: Record<string, unknown> | null = null;
  beds = 2;
  roomVersion = NOW;
  report = { status: 'pending', review_version: 1 };
  uploads: { url: string; init: RequestInit | undefined }[] = [];

  override intercept = (call: Call) => this.more(call);

  private more(call: Call): Response | undefined {
    const { method, path } = call;
    const body = call.body as Record<string, string>;
    const admin = this.user?.role === 'admin';
    if (path === '/auth/login') {
      const user = this.accounts.get(body.email!);
      if (!user || body.password !== PASSWORD) return apiError(401, 'INVALID_CREDENTIALS');
      this.user = user;
      return json({ user });
    }
    if (path === '/auth/admin/session') return admin ? json(this.user) : apiError(403, 'FORBIDDEN');
    if (path.startsWith('/admin/') && !admin) return apiError(403, 'FORBIDDEN_ROLE');
    if (path === '/properties') return json({ items: [card], total: 1, page: 1, page_size: 12 });
    if (path.startsWith('/saved')) return this.savedRoute(method, path);
    if (path === '/notifications/unread-count') return json({ unread_count: 0 });
    if (path === '/property-categories') return json({ items: [{ id: CATEGORY, name: 'PG' }] });
    if (path === '/owner/application') {
      if (method === 'GET') return json({ application: this.application });
      this.application = {
        ...(this.application ?? { documents: [], created_at: NOW, review_notes: null }),
        ...body,
        id: APPLICATION,
        status: body.action === 'submit' ? 'submitted' : 'draft',
        updated_at: NOW,
      };
      delete this.application.action;
      this.approval = String(this.application.status);
      return json(this.application);
    }
    if (path === '/owner/documents/presign')
      return json({
        upload_url:
          'https://acct.r2.cloudflarestorage.com/private/key.pdf?X-Amz-Signature=synthetic',
        storage_key: 'host-applications/u/key.pdf',
        expires_in: 300,
        upload_token: 'payload.signature',
        content_type: 'application/pdf',
      });
    if (path === '/owner/documents') {
      const document = {
        id: uuid(9, 3),
        doc_type: 'property_proof',
        content_type: 'application/pdf',
        size_bytes: 8,
        status: 'uploaded',
        created_at: NOW,
      };
      this.application = { ...this.application, documents: [document] };
      return json(document, 201);
    }
    if (path === '/owner/properties' && method === 'POST') {
      this.listing = { ...this.emptyListing(), ...body };
      return json(this.listing, 201);
    }
    if (path === '/owner/properties') return json(this.listing ? [this.listing] : []);
    if (path === `/owner/properties/${PROPERTY}`) return json(this.listing);
    if (path === '/owner/dashboard') return json(this.withRooms());
    if (path === `/owner/rooms/${ROOM}/availability`) {
      if (body.expected_updated_at !== this.roomVersion)
        return apiError(409, 'STALE_AVAILABILITY_STATE');
      this.beds = Number(body.available_beds);
      this.roomVersion = '2026-12-23T07:00:00.000000Z';
      return json({
        room: this.room(),
        property_id: PROPERTY,
        last_availability_update_at: this.roomVersion,
        is_availability_stale: false,
      });
    }
    if (path === '/admin/hosts') return json({ ...this.hostPage() });
    if (path === `/admin/hosts/${APPLICATION}`) {
      if (method === 'PATCH') {
        this.application = { ...this.application, status: 'approved' };
        this.approval = 'approved';
      }
      return json(this.hostView());
    }
    if (path === '/admin/reports') {
      const open = this.report.status === (call.query.get('status') ?? this.report.status);
      return json({
        items: open ? [this.reportView()] : [],
        total: open ? 1 : 0,
        page: 1,
        page_size: 20,
      });
    }
    if (path === `/admin/reports/${REPORT}`) {
      if (method === 'PATCH') this.report = { status: 'dismissed', review_version: 2 };
      return json(this.reportView());
    }
    return undefined;
  }

  private savedRoute(method: string, path: string) {
    if (this.user?.role !== 'tenant') return apiError(403, 'FORBIDDEN_ROLE');
    const mine = this.saved.get(this.user.id) ?? new Set<string>();
    this.saved.set(this.user.id, mine);
    const id = path.split('/')[2];
    if (!id)
      return json({
        items: [...mine].map((property_id) => ({
          property_id,
          saved_at: NOW,
          available: true,
          property: card,
        })),
        total: mine.size,
        limit: 200,
      });
    if (method === 'POST') mine.add(id);
    else mine.delete(id);
    return new Response(null, { status: 204 });
  }

  private emptyListing() {
    return {
      id: PROPERTY,
      owner_id: OWNER.id,
      slug: 'hill-view',
      description: null,
      gender_policy: null,
      food_policy: null,
      visitor_policy: null,
      curfew_time: null,
      smoking_policy: null,
      status: 'draft',
      verification_status: 'unverified',
      published_at: null,
      last_availability_update_at: null,
      view_count: 0,
      created_at: NOW,
      updated_at: NOW,
      location: null,
      rooms: [],
      images: [],
      amenity_ids: [],
    };
  }

  private room() {
    return {
      id: ROOM,
      property_id: PROPERTY,
      sharing_type: 'double',
      description: null,
      monthly_rent: 6500,
      security_deposit: 0,
      additional_charges: null,
      total_beds: 4,
      available_beds: this.beds,
      is_active: true,
      created_at: NOW,
      updated_at: this.roomVersion,
    };
  }

  private withRooms() {
    const pending = this.visits.filter((visit) => visit.status === 'pending').length;
    const none = { draft: 0, pending_review: 0, changes_requested: 0 };
    return {
      listing_counts: { total: 1, ...none, approved: 1, rejected: 0, suspended: 0, archived: 0 },
      pending_visit_requests_count: pending,
      enquiries: { supported: false, count: null, label: 'Enquiries (coming in T-40)' },
      stale_threshold_days: 14,
      needs_attention: {
        stale_availability: [],
        pending_visits: pending
          ? [{ property_id: PROPERTY, property_name: 'Hill View PG', pending_count: pending }]
          : [],
        changes_requested: [],
      },
      properties: [
        {
          id: PROPERTY,
          name: 'Hill View PG',
          slug: 'hill-view',
          status: 'approved',
          verification_status: 'verified',
          public_address_text: 'Tadong, Gangtok',
          last_availability_update_at: this.roomVersion,
          is_availability_stale: false,
          updated_at: NOW,
          total_beds: 4,
          available_beds: this.beds,
          pending_visit_count: pending,
          review_notes: null,
          rejection_reason: null,
          suspension_reason: null,
          rooms: [this.room()],
        },
      ],
      total_properties: 1,
      limit: 20,
      offset: 0,
    };
  }

  private hostView() {
    return {
      notes: null,
      review_notes: null,
      reviewed_by: null,
      reviewed_at: null,
      submitted_at: NOW,
      business_name: null,
      city_location_id: null,
      ...this.application,
      owner_id: OWNER.id,
      owner_email: OWNER.email,
      owner_account_status: 'active',
      document_count: 1,
    };
  }

  private hostPage() {
    const waiting = this.application?.status === 'submitted';
    return {
      items: waiting ? [this.hostView()] : [],
      total: waiting ? 1 : 0,
      page: 1,
      page_size: 20,
    };
  }

  private reportView() {
    return {
      id: REPORT,
      target_type: 'listing',
      target_id: PROPERTY,
      target_label: 'Hill View PG',
      reason: 'inaccurate_details',
      ...this.report,
      reporter_email: TENANT.email,
      reporter_role: 'tenant',
      created_at: NOW,
      updated_at: NOW,
      details: 'The rooms are not as shown',
      visit_id: null,
      reporter_id: TENANT.id,
      listing: {
        property_id: PROPERTY,
        name: 'Hill View PG',
        slug: 'hill-view',
        status: 'approved',
        review_version: 1,
        owner_id: OWNER.id,
        owner_email: OWNER.email,
        owner_account_status: 'active',
      },
      user: null,
      other_open_reports: 0,
      history: [],
    };
  }
}

let server: JourneyServer;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  server = new JourneyServer();
  server.user = null;
  server.install();
  // Direct uploads leave the API client, so they are recorded separately.
  const spy = vi.mocked(globalThis.fetch);
  const api = spy.getMockImplementation()!;
  spy.mockImplementation((input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith('https://acct.r2.cloudflarestorage.com/')) return api(input, init);
    server.uploads.push({ url, init });
    return Promise.resolve(new Response(null, { status: 200 }));
  });
});
afterEach(async () => {
  cleanup();
  await settle(0);
  vi.restoreAllMocks();
});

/** The production providers and a data router, which the listing wizard needs. */
function renderApp(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
    initialEntries: [path],
  });
  return render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  );
}

async function signInThroughTheForm(email: string, password = PASSWORD) {
  const field = await screen.findByLabelText(/Email address/);
  await userEvent.clear(field);
  await userEvent.type(field, email);
  await userEvent.clear(screen.getByLabelText('Password'));
  await userEvent.type(screen.getByLabelText('Password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in to DormioStay' }));
}

/** Nothing secret is kept where a script or another person using the browser could read it. */
function expectNothingStored(...secrets: string[]) {
  const stores = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
  const page = `${window.location.href} ${document.cookie}`;
  for (const secret of [PASSWORD, 'sess.t30', ...secrets]) {
    expect(stores).not.toContain(secret);
    expect(page).not.toContain(secret);
  }
}

/** Every write carried the CSRF token, and no request carried a native credential. */
function expectSafeTransport() {
  const writes = server.calls.filter((call) => call.method !== 'GET');
  expect(writes.length).toBeGreaterThan(0);
  for (const call of writes) expect(call.headers.get('X-CSRF-Token')).toBe('sess.t30');
  for (const call of server.calls) {
    expect(call.headers.has('Authorization')).toBe(false);
    expect(call.headers.has('X-Client-Type')).toBe(false);
    expect(call.query.toString()).not.toContain('sess.');
  }
}

describe('T-45 student journey', () => {
  it('finds a stay as a guest, signs in, saves it, asks for a visit and leaves nothing behind', async () => {
    renderApp('/search');
    await userEvent.click((await screen.findAllByRole('link', { name: /Hill View PG/ }))[0]!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Hill View PG' })).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Request a visit' }));
    const gate = await screen.findByRole('dialog', { name: 'Sign in to continue' });
    await userEvent.click(within(gate).getByRole('link', { name: 'Sign in' }));
    await signInThroughTheForm(TENANT.email, 'wrong-password-1');
    expect(await screen.findByRole('alert')).toBeVisible();
    await signInThroughTheForm(TENANT.email);

    // Back on the stay; nothing was submitted on the student's behalf.
    expect(await screen.findByRole('heading', { level: 1, name: 'Hill View PG' })).toBeVisible();
    expect(server.writes).toHaveLength(0);
    await userEvent.click((await screen.findAllByRole('button', { name: /^Save/ }))[0]!);
    await waitFor(() => expect(server.saved.get(TENANT.id)).toEqual(new Set([PROPERTY])));

    await userEvent.click(screen.getByRole('button', { name: 'Request a visit' }));
    const at = Date.now() + 2 * DAY;
    fireEvent.change(await screen.findByLabelText('Date'), { target: { value: istDateInput(at) } });
    fireEvent.change(screen.getByLabelText('Time (IST)'), { target: { value: istTimeInput(at) } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send request' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Your visit request was sent')).toBeVisible();
    expect(server.writes).toHaveLength(1);
    cleanup();

    renderApp('/tenant/saved');
    expect((await screen.findAllByText('Hill View PG'))[0]).toBeVisible();
    cleanup();
    renderApp('/tenant/visits');
    expect(await screen.findByRole('heading', { name: 'Hill View PG' })).toBeVisible();

    // Another student on the same browser sees neither the bookmark nor the visit.
    await signOut();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Hill View PG' })).toBeNull());
    await signInThroughTheForm(TENANT_2.email);
    await waitFor(() => expect(screen.queryByLabelText('Password')).toBeNull());
    expect(await screen.findByText('No visits yet')).toBeVisible();
    expect(document.body).not.toHaveTextContent('Hill View PG');
    expectSafeTransport();
    expectNothingStored(TENANT.email);
  });

  it('keeps a student out of the Owner and Admin areas without asking the API for their data', async () => {
    server.user = TENANT;
    for (const path of [
      '/owner',
      '/owner/properties',
      '/owner/visits',
      '/admin',
      '/admin/reports',
    ]) {
      renderApp(path);
      await waitFor(() => expect(server.count('GET', '/auth/me')).toBeGreaterThan(0));
      await settle();
      expect(server.count('GET', /^\/(owner|admin)\//)).toBe(0);
      cleanup();
      server.calls = [];
    }
  });
});

describe('T-45 owner and Admin journey', () => {
  it('goes from application to approval, a draft listing, availability and a visit answer', async () => {
    server.user = OWNER;
    server.approval = 'draft';
    renderApp('/owner/application');
    fireEvent.change(await screen.findByLabelText(/Legal full name/), {
      target: { value: 'Karma Bhutia' },
    });
    fireEvent.change(screen.getByLabelText(/Contact phone/), {
      target: { value: '+91 98000 00045' },
    });
    fireEvent.change(screen.getByLabelText(/Property address/), {
      target: { value: '5th Mile, Tadong' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(server.application).toMatchObject({ status: 'draft' }));
    const proof = new File(['%PDF-1.7'], 'proof.pdf', { type: 'application/pdf' });
    await waitFor(() => expect(screen.getByLabelText(/Choose & upload file/)).toBeEnabled());
    fireEvent.change(screen.getByLabelText(/Choose & upload file/), { target: { files: [proof] } });
    await waitFor(() => expect(server.count('POST', '/owner/documents')).toBe(1));
    // The file goes straight to storage, without the session.
    expect(server.uploads).toHaveLength(1);
    expect(server.uploads[0]!.init).toMatchObject({ method: 'PUT', credentials: 'omit' });
    expect(new Headers(server.uploads[0]!.init?.headers).has('X-CSRF-Token')).toBe(false);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Submit application' })).toBeEnabled(),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Submit application' }));
    await waitFor(() => expect(server.application).toMatchObject({ status: 'submitted' }));
    cleanup();

    // Not approved yet: the listings page leads back to the application.
    renderApp('/owner/properties');
    expect(await screen.findByText('Submitted for review')).toBeVisible();
    expect(screen.queryByRole('link', { name: /Add new property/ })).toBeNull();
    await signOut();
    cleanup();

    server.user = ADMIN;
    renderApp('/admin/hosts');
    await userEvent.click(await screen.findByRole('button', { name: 'Review' }));
    fireEvent.change(await screen.findByLabelText(/Review notes/), {
      target: { value: 'Documents match' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Approve Host Application' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(server.approval).toBe('approved'));
    const approve = server.calls.find((c) => c.method === 'PATCH')!;
    expect(approve.body).toEqual({
      action: 'approve',
      review_notes: 'Documents match',
      expected_updated_at: NOW,
    });
    await signOut();
    cleanup();

    server.user = OWNER;
    renderApp('/owner/properties');
    await userEvent.click((await screen.findAllByRole('link', { name: /Add new property/ }))[0]!);
    await userEvent.type(await screen.findByLabelText(/Property name/), 'Hill View PG');
    await userEvent.click(await screen.findByRole('radio', { name: 'PG' }));
    await userEvent.click(screen.getByRole('button', { name: /Save & next/ }));
    expect(await screen.findByRole('heading', { name: /Where is your property/ })).toBeVisible();
    expect(server.listing).toMatchObject({ name: 'Hill View PG', status: 'draft' });
    cleanup();

    server.add('pending', { property_name: 'Hill View PG', property_slug: 'hill-view' });
    renderApp('/owner/availability');
    await userEvent.click(
      await screen.findByRole('button', { name: /Decrease available beds for Hill View PG/ }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: /Save available beds for Hill View PG/ }),
    );
    await waitFor(() => expect(server.beds).toBe(1));
    expect(server.calls.find((c) => c.path.endsWith('/availability'))!.body).toEqual({
      available_beds: 1,
      expected_updated_at: NOW,
    });
    cleanup();

    renderApp('/owner/visits');
    await userEvent.click(await screen.findByRole('button', { name: /^Accept: Asha Rai/ }));
    await waitFor(() => expect(server.visits[0]!.status).toBe('accepted'));
    expect(server.writes).toHaveLength(1);
    expectSafeTransport();
    expectNothingStored('X-Amz-Signature', 'payload.signature');
  });

  it('lets an Admin close a report, and refuses the area once MFA is no longer valid', async () => {
    server.user = ADMIN;
    renderApp('/admin/reports');
    await userEvent.click(
      await screen.findByRole('button', { name: /Review report about Hill View PG/ }),
    );
    fireEvent.change(await screen.findByLabelText('Internal note (required)'), {
      target: { value: 'Photos checked with the owner' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(server.report.status).toBe('dismissed'));
    const decision = server.calls.find((call) => call.method === 'PATCH')!;
    expect(decision.body).toEqual({
      action: 'dismiss',
      expected_version: 1,
      internal_note: 'Photos checked with the owner',
    });
    expectSafeTransport();
    cleanup();

    const more = server.intercept;
    server.calls = [];
    server.intercept = (call) =>
      call.path === '/auth/admin/session' ? apiError(403, 'MFA_REQUIRED') : more(call);
    renderApp('/admin/reports');
    expect(await screen.findByRole('heading', { name: 'Admin sign in' })).toBeVisible();
    expect(server.count('GET', /^\/admin\//)).toBe(0);
    expect(document.body).not.toHaveTextContent('Hill View PG');
  });
});
