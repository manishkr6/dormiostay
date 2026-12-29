import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/ui/toast';
import * as hostAppApi from '../../lib/host-application-api';
import { HostApplicationPage } from './HostApplicationPage';

vi.mock('../../lib/auth-store', () => ({
  // The approval lock and its status check are covered in owner-lock.test.tsx.
  useOptionalAuth: () => undefined,
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 'owner-1', role: 'owner', email_verified: true },
  }),
}));

vi.mock('../../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    locations: {
      data: [
        {
          id: 'loc-tadong',
          name: 'Tadong',
          type: 'neighbourhood',
          parent_id: null,
          latitude: null,
          longitude: null,
          aliases: [],
          display_order: 1,
        },
      ],
      isLoading: false,
      error: null,
    },
    institutions: { data: [], isLoading: false, error: null },
    amenities: { data: [], isLoading: false, error: null },
    propertyCategories: { data: [], isLoading: false, error: null },
  }),
}));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter>
          <HostApplicationPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('HostApplicationPage (T-16)', () => {
  it('rejects full Aadhaar input and invalid file types/sizes before presign', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/owner/application')) {
        return new Response(JSON.stringify({ application: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    await screen.findByText('Not started');

    fireEvent.change(screen.getByLabelText(/Legal full name/i), {
      target: { value: 'Karma Bhutia' },
    });
    fireEvent.change(screen.getByLabelText(/Contact phone/i), {
      target: { value: '+91 98765 43210' },
    });
    fireEvent.change(screen.getByLabelText(/Property address/i), {
      target: { value: 'Tadong 1234 5678 9012 Gangtok' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(
      await screen.findByText(/Do not enter a full 12-digit Aadhaar number/i),
    ).toBeInTheDocument();

    const fileInput = screen.getByLabelText(/Choose & upload file/i) as HTMLInputElement;
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/Only PDF, JPG, or PNG files are allowed/i)).toBeInTheDocument();

    const bigFile = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInput, { target: { files: [bigFile] } });
    expect(
      await screen.findByText(/File size must be between 1 byte and 5 MB/i),
    ).toBeInTheDocument();

    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/documents/presign'))).toBe(
      false,
    );
  });

  it('runs draft -> presign -> direct R2 PUT -> confirm -> submit flow over fetch', async () => {
    const draftApp: hostAppApi.HostApplication = {
      id: 'app-1',
      status: 'draft',
      legal_name: 'Karma Bhutia',
      business_name: 'Sikkim Stay',
      contact_phone: '+91 98765 43210',
      property_address: 'Tadong 5th Mile, Gangtok',
      city_location_id: 'loc-tadong',
      notes: null,
      review_notes: null,
      submitted_at: null,
      reviewed_at: null,
      created_at: '2026-12-11T00:00:00Z',
      updated_at: '2026-12-11T00:00:00Z',
      documents: [
        {
          id: 'doc-1',
          doc_type: 'property_proof',
          content_type: 'application/pdf',
          size_bytes: 2048,
          status: 'uploaded',
          created_at: '2026-12-11T00:00:00Z',
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/v1/auth/csrf')) {
        return new Response(JSON.stringify({ token: 'csrf-t16-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/owner/application') && method === 'GET') {
        return new Response(JSON.stringify({ application: draftApp }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/owner/documents/presign')) {
        return new Response(
          JSON.stringify({
            upload_url:
              'https://acct.r2.cloudflarestorage.com/dormiostay-private/host-applications/u/k.pdf?X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost%3Bif-none-match&X-Amz-Signature=abc',
            storage_key: 'host-applications/u/k.pdf',
            expires_in: 300,
            upload_token: 'payload.sig',
            content_type: 'application/pdf',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('https://acct.r2.cloudflarestorage.com/')) {
        expect(init?.method).toBe('PUT');
        expect(init?.credentials).toBe('omit');
        expect(init?.headers).toEqual({ 'Content-Type': 'application/pdf', 'If-None-Match': '*' });
        expect(init?.body).toBeInstanceOf(File);
        return new Response(null, { status: 200 });
      }
      if (url.endsWith('/api/v1/owner/documents')) {
        return new Response(
          JSON.stringify({
            id: 'doc-2',
            doc_type: 'property_proof',
            content_type: 'application/pdf',
            size_bytes: 8,
            status: 'uploaded',
            created_at: '2026-12-11T00:01:00Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/owner/application') && method === 'POST') {
        return new Response(JSON.stringify({ ...draftApp, status: 'submitted' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    await screen.findByDisplayValue('Karma Bhutia');

    const fileInput = screen.getByLabelText(/Choose & upload file/i) as HTMLInputElement;
    const validFile = new File(['%PDF-1.4'], 'deed.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) => String(u).endsWith('/api/v1/owner/documents')),
      ).toBe(true);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));
    await waitFor(() => {
      const submitCall = fetchMock.mock.calls.find(
        ([u, init]) => String(u).endsWith('/api/v1/owner/application') && init?.method === 'POST',
      );
      expect(submitCall).toBeTruthy();
      expect(JSON.parse(submitCall![1]!.body as string)).toEqual(
        expect.objectContaining({ action: 'submit', legal_name: 'Karma Bhutia' }),
      );
    });
  });

  it('preserves the draft after a failed PUT and retries with a fresh upload link', async () => {
    const draft = {
      id: 'draft',
      status: 'draft',
      legal_name: 'Saved owner',
      contact_phone: '9876543210',
      property_address: 'Tadong road',
      documents: [],
    };
    let issued = 0;
    let confirmed = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/owner/application')) return Response.json({ application: draft });
        if (url.endsWith('/auth/csrf')) return Response.json({ token: 'csrf-t16-token' });
        if (url.endsWith('/documents/presign')) {
          issued++;
          return Response.json({
            upload_url: `https://acct.r2.cloudflarestorage.com/upload/${issued}`,
            storage_key: `key-${issued}`,
            upload_token: 'token',
            content_type: 'application/pdf',
            expires_in: 300,
          });
        }
        if (url.includes('acct.r2.cloudflarestorage.com/upload/'))
          return new Response(null, { status: issued === 1 ? 503 : 200 });
        if (url.endsWith('/owner/documents')) {
          confirmed++;
          return Response.json({ id: 'doc' }, { status: 201 });
        }
        return new Response(null, { status: 404 });
      }),
    );
    renderPage();
    await screen.findByDisplayValue('Saved owner');
    const input = screen.getByLabelText(/Choose & upload file/i);
    const file = new File(['%PDF-1.4'], 'proof.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('503');
    expect(confirmed).toBe(0);
    expect(screen.getByDisplayValue('Saved owner')).toBeInTheDocument();
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(confirmed).toBe(1));
    expect(issued).toBe(2);
  });

  it('shows reviewer feedback on needs_info and allows resubmission', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/owner/application')) {
        return new Response(
          JSON.stringify({
            application: {
              id: 'app-1',
              status: 'needs_info',
              legal_name: 'Karma Bhutia',
              business_name: null,
              contact_phone: '+91 98765 43210',
              property_address: 'Tadong, Gangtok',
              city_location_id: null,
              notes: null,
              review_notes: 'Please upload a clearer electricity bill.',
              submitted_at: null,
              reviewed_at: '2026-12-11T01:00:00Z',
              created_at: '2026-12-11T00:00:00Z',
              updated_at: '2026-12-11T01:00:00Z',
              documents: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    expect(
      await screen.findByText('Please upload a clearer electricity bill.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resubmit application' })).toBeEnabled();
  });

  it('sends CSRF header and single-encoded JSON over real fetch boundary', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void init;
      const url = String(input);
      if (url.endsWith('/api/v1/auth/csrf')) {
        return new Response(JSON.stringify({ token: 'csrf-t16-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          id: 'app-1',
          status: 'draft',
          legal_name: 'Karma Bhutia',
          business_name: null,
          contact_phone: '+91 98765 43210',
          property_address: 'Tadong, Gangtok',
          city_location_id: null,
          notes: null,
          review_notes: null,
          submitted_at: null,
          reviewed_at: null,
          created_at: '2026-12-11T00:00:00Z',
          updated_at: '2026-12-11T00:00:00Z',
          documents: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    await hostAppApi.upsertOwnHostApplication({
      action: 'draft',
      legal_name: 'Karma Bhutia',
      business_name: null,
      contact_phone: '+91 98765 43210',
      property_address: 'Tadong, Gangtok',
      city_location_id: null,
      notes: null,
    });

    const postCall = fetchMock.mock.calls.find(([u]) =>
      String(u).endsWith('/api/v1/owner/application'),
    );
    expect(postCall).toBeTruthy();
    const init = postCall![1]!;
    expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('csrf-t16-token');
    expect(init.credentials).toBe('include');
    expect(typeof init.body).toBe('string');
    const parsed = JSON.parse(init.body as string);
    expect(parsed).toEqual(
      expect.objectContaining({ action: 'draft', legal_name: 'Karma Bhutia' }),
    );
  });
});
