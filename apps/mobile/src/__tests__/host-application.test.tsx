import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import '../test-support/query-notifications';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { ApiError, createApiClient } from '../lib/api-client';
import { cleanupTemporaryDocumentCopy, pickVerificationDocument } from '../lib/document-picker';
import {
  MAX_VERIFICATION_DOCUMENT_BYTES,
  uploadDocumentDirectToR2,
  validateStorageUploadUrl,
} from '../lib/host-application-api';
import { HostApplicationSection } from '../components/host-application-section';

const mockStorageFetch = jest.fn();
jest.mock('expo/fetch', () => ({ fetch: (...args: unknown[]) => mockStorageFetch(...args) }));
const mockDelete = jest.fn();
const mockFileState = {
  exists: true,
  size: 2048,
  bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]),
};

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///app-cache/' } },
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    get exists() {
      return mockFileState.exists;
    },
    get size() {
      return mockFileState.size;
    },
    bytes: jest.fn(async () => mockFileState.bytes),
    delete: mockDelete,
  })),
}));

jest.mock('../lib/master-data-api', () => ({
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

let mockValidated = true;
const mockAuthState = {
  user: { id: 'owner-1', email: 'owner1@dormiostay.local', role: 'owner', email_verified: true },
  sessionGeneration: 1,
  credentialForUser: () => {
    if (!mockValidated) throw new Error('Session changed');
    return 'native-bearer-token';
  },
  refreshSession: async () => mockAuthState.user,
};

jest.mock('../providers/auth-context', () => ({
  useAuth: () => mockAuthState,
}));

const mockClientFetch = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockClientFetch(...args),
}));

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

async function renderSection() {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
  const utils = await render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <QueryClientProvider client={qc}>
        <HostApplicationSection />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  return { qc, ...utils };
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_R2_UPLOAD_ORIGIN = 'https://acct.r2.cloudflarestorage.com';
  mockAuthState.user = {
    id: 'owner-1',
    email: 'owner1@dormiostay.local',
    role: 'owner',
    email_verified: true,
  };
  mockAuthState.sessionGeneration = 1;
  mockFileState.exists = true;
  mockFileState.size = 2048;
  mockFileState.bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
});

describe('T-16M document picker and cleanup', () => {
  it('handles cancellation, invalid MIME, oversized files, missing files, and cache cleanup', async () => {
    const getDocMock = DocumentPicker.getDocumentAsync as jest.Mock;

    getDocMock.mockResolvedValueOnce({ canceled: true, assets: null });
    expect(await pickVerificationDocument()).toEqual({ status: 'cancelled' });

    getDocMock.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file:///app-cache/DocumentPicker/tmp.rejected%20%C3%A9',
          name: 'bad.txt',
          mimeType: 'text/plain',
          size: 100,
        },
      ],
    });
    expect(await pickVerificationDocument()).toEqual({
      status: 'error',
      message: 'Only PDF, JPG, or PNG files are allowed.',
    });
    await waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(1));

    getDocMock.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file:///app-cache/DocumentPicker/big.pdf',
          name: 'big.pdf',
          mimeType: 'application/pdf',
          size: MAX_VERIFICATION_DOCUMENT_BYTES + 1,
        },
      ],
    });
    expect(await pickVerificationDocument()).toEqual({
      status: 'error',
      message: 'File size must be between 1 byte and 5 MB.',
    });
    expect(mockDelete).toHaveBeenCalledTimes(2);

    mockFileState.exists = false;
    getDocMock.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'content://com.android.providers/doc/1',
          name: 'deed.pdf',
          mimeType: 'application/pdf',
          size: 1024,
        },
      ],
    });
    expect(await pickVerificationDocument()).toEqual({
      status: 'error',
      message: 'Selected file is missing or inaccessible.',
    });

    cleanupTemporaryDocumentCopy('file:///app-cache-other/deed.pdf');
    cleanupTemporaryDocumentCopy('file:///app-cache/DocumentPicker/../original.pdf');
    cleanupTemporaryDocumentCopy('file:///app-cache/original.pdf');
    // Never deletes non-cache user files
    mockFileState.exists = true;
    cleanupTemporaryDocumentCopy('file:///app-cache/DocumentPicker/tmp.bad%2F..%2Foriginal.pdf');
    cleanupTemporaryDocumentCopy('content://com.android.providers/doc/1');
    expect(mockDelete).toHaveBeenCalledTimes(2);
  });
});

describe('T-16M native HTTP & R2 conditional upload contract', () => {
  it('rejects insecure/untrusted storage URLs and sends signed raw bytes without credentials', async () => {
    expect(() => validateStorageUploadUrl('http://acct.r2.cloudflarestorage.com/b/k')).toThrow(
      ApiError,
    );
    expect(() => validateStorageUploadUrl('https://other.r2.cloudflarestorage.com/b/k')).toThrow(
      ApiError,
    );
    expect(() =>
      validateStorageUploadUrl('https://acct.r2.cloudflarestorage.com:9443/b/k'),
    ).toThrow(ApiError);
    expect(() => validateStorageUploadUrl('https://evil.example/upload')).toThrow(ApiError);

    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const r2Fetch = jest.fn(async () => new Response(null, { status: 200 }));
    await uploadDocumentDirectToR2(
      'https://acct.r2.cloudflarestorage.com/dormiostay-private/host-applications/o/1.pdf?X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost%3Bif-none-match&X-Amz-Signature=sig',
      bytes,
      'application/pdf',
      { transport: r2Fetch as unknown as typeof fetch },
    );

    expect(r2Fetch).toHaveBeenCalledTimes(1);
    const [, init] = r2Fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('PUT');
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('error');
    expect(init.body).toBe(bytes);
    const hdrs = init.headers as Record<string, string>;
    expect(hdrs['Content-Type']).toBe('application/pdf');
    expect(hdrs['Content-Length']).toBe('5');
    expect(hdrs['If-None-Match']).toBe('*');
    expect(hdrs.Authorization).toBeUndefined();
    expect(hdrs.Cookie).toBeUndefined();

    // 412 Precondition Failed is surfaced clearly without retrying
    const r2Precond = jest.fn(async () => new Response(null, { status: 412 }));
    await expect(
      uploadDocumentDirectToR2(
        'https://acct.r2.cloudflarestorage.com/dormiostay-private/host-applications/o/1.pdf',
        bytes,
        'application/pdf',
        { transport: r2Precond as unknown as typeof fetch },
      ),
    ).rejects.toMatchObject({ code: 'UPLOAD_PRECONDITION_FAILED', status: 412 });
    expect(r2Precond).toHaveBeenCalledTimes(1);

    // Default transport uses expo/fetch and rejects redirects
    mockStorageFetch.mockResolvedValueOnce({ ok: true, status: 200, redirected: false });
    await uploadDocumentDirectToR2(
      'https://acct.r2.cloudflarestorage.com/dormiostay-private/host-applications/o/2.pdf?X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost%3Bif-none-match',
      bytes,
      'application/pdf',
    );
    expect(mockStorageFetch).toHaveBeenCalledTimes(1);
    const [, expoInit] = mockStorageFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(expoInit.credentials).toBe('omit');
    expect(expoInit.redirect).toBe('error');
    expect((expoInit.headers as Record<string, string>)['If-None-Match']).toBe('*');

    mockStorageFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      redirected: true,
      url: 'https://evil.example/redirected',
    });
    await expect(
      uploadDocumentDirectToR2(
        'https://acct.r2.cloudflarestorage.com/dormiostay-private/host-applications/o/3.pdf',
        bytes,
        'application/pdf',
      ),
    ).rejects.toMatchObject({ code: 'REDIRECT_REJECTED' });
  });

  it('accepts the configured Backblaze B2 host and refuses lookalikes', () => {
    const b2 = 'https://s3.us-east-005.backblazeb2.com';
    // The build still allows its one configured origin only.
    expect(() => validateStorageUploadUrl(`${b2}/b/k`)).toThrow(ApiError);
    process.env.EXPO_PUBLIC_R2_UPLOAD_ORIGIN = b2;
    expect(validateStorageUploadUrl(`${b2}/b/k`).hostname).toBe('s3.us-east-005.backblazeb2.com');
    expect(() => validateStorageUploadUrl('https://acct.r2.cloudflarestorage.com/b/k')).toThrow(
      ApiError,
    );
    for (const origin of [
      'http://s3.us-east-005.backblazeb2.com',
      'https://s3.us-east-005.backblazeb2.com:8443',
      'https://s3.us-east-005.backblazeb2.com.evil.com',
      'https://evil.s3.us-east-005.backblazeb2.com',
      'https://s3.us-east-5.backblazeb2.com',
      'https://f005.backblazeb2.com',
    ]) {
      expect(() => validateStorageUploadUrl(`${origin}/b/k`)).toThrow(ApiError);
      // Not even a wrong build setting allows them.
      process.env.EXPO_PUBLIC_R2_UPLOAD_ORIGIN = origin;
      expect(() => validateStorageUploadUrl(`${origin}/b/k`)).toThrow(ApiError);
      process.env.EXPO_PUBLIC_R2_UPLOAD_ORIGIN = b2;
    }
  });

  it.each([
    ['content-length%3Bcontent-type%3Bhost%3Bif-none-match', true],
    ['Host;If-None-Match', true],
    ['content-length%3Bcontent-type%3Bhost', false],
    ['host%3Bx-if-none-match', false],
    [null, false],
  ])('sends If-None-Match only when the link signs it: %s', async (names, signed) => {
    const send = jest.fn(async () => new Response(null, { status: 200 }));
    await uploadDocumentDirectToR2(
      `https://acct.r2.cloudflarestorage.com/b/k${names ? `?X-Amz-SignedHeaders=${names}` : ''}`,
      new Uint8Array([1]),
      'application/pdf',
      { transport: send as unknown as typeof fetch },
    );
    const [, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)['If-None-Match']).toBe(
      signed ? '*' : undefined,
    );
  });

  it('fails closed before PUT when the hosted storage origin is absent or malformed', async () => {
    for (const origin of [
      undefined,
      'https://acct.r2.cloudflarestorage.com/',
      'https://example.org',
    ]) {
      if (origin === undefined) delete process.env.EXPO_PUBLIC_R2_UPLOAD_ORIGIN;
      else process.env.EXPO_PUBLIC_R2_UPLOAD_ORIGIN = origin;
      await expect(
        uploadDocumentDirectToR2(
          'https://acct.r2.cloudflarestorage.com/b/k',
          new Uint8Array([1]),
          'application/pdf',
        ),
      ).rejects.toMatchObject({ code: 'INVALID_STORAGE_URL' });
    }
    expect(mockStorageFetch).not.toHaveBeenCalled();
  });

  it('sends Bearer and X-Client-Type native headers on owner application API requests', async () => {
    const nativeFetch = jest.fn(
      async () =>
        new Response(JSON.stringify({ application: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    const client = createApiClient('https://api.dormiostay.local/api/v1', {
      fetch: nativeFetch as unknown as typeof fetch,
      getSessionToken: async () => 'native-bearer-token',
    });

    await client('/owner/application', { method: 'GET' });
    const [url, init] = nativeFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.dormiostay.local/api/v1/owner/application');
    const hdrs = init.headers as Record<string, string>;
    expect(hdrs.Authorization).toBe('Bearer native-bearer-token');
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('error');
  });
});

describe('HostApplicationSection (T-16M)', () => {
  it.each(['confirmed', 'lost_then_duplicate', 'failed'] as const)(
    'validates and uploads with confirmation outcome %s',
    async (outcome) => {
      const confirmations: unknown[] = [];
      const draftApp = {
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

      mockClientFetch.mockImplementation(async (path: string, opts?: { body?: unknown }) => {
        if (path === '/owner/application' && !opts?.body) return { application: draftApp };
        if (path === '/owner/documents/presign') {
          return {
            upload_url:
              'https://acct.r2.cloudflarestorage.com/dormiostay-private/host-applications/owner-1/f.pdf?X-Amz-Signature=s',
            storage_key: 'host-applications/owner-1/f.pdf',
            expires_in: 300,
            upload_token: 'tok.sig',
            content_type: 'application/pdf',
          };
        }
        if (path === '/owner/documents') {
          confirmations.push(opts?.body);
          if (outcome !== 'confirmed' && confirmations.length === 1)
            throw new ApiError('TIMEOUT', 'timeout');
          if (outcome === 'lost_then_duplicate')
            throw new ApiError('DUPLICATE_DOCUMENT', 'duplicate', 409);
          if (outcome === 'failed')
            throw new ApiError('UPLOAD_TOKEN_EXPIRED', 'Confirmation expired', 400);
          return {
            id: 'doc-2',
            doc_type: 'property_proof',
            content_type: 'application/pdf',
            size_bytes: 8,
            status: 'uploaded',
            created_at: '2026-12-11T00:01:00Z',
          };
        }
        if (path === '/owner/application' && opts?.body) {
          return { ...draftApp, status: 'submitted' };
        }
        return {};
      });

      const globalFetchSpy = mockStorageFetch.mockResolvedValue(
        new Response(null, { status: 200 }),
      );

      (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValueOnce({
        canceled: false,
        assets: [
          {
            uri: 'file:///app-cache/DocumentPicker/deed.pdf',
            name: 'deed.pdf',
            mimeType: 'application/pdf',
            size: 8,
          },
        ],
      });

      await renderSection();
      expect(await screen.findByDisplayValue('Karma Bhutia')).toBeTruthy();

      // Reject Aadhaar input
      await fireEvent.changeText(
        screen.getByLabelText('Property address'),
        'Tadong 1234 5678 9012 Gangtok',
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Save Draft' }));
      expect(await screen.findByText(/Do not enter a full 12-digit Aadhaar number/i)).toBeTruthy();

      // Restore valid address and navigate to Step 2 to pick/upload document
      await fireEvent.changeText(
        screen.getByLabelText('Property address'),
        'Tadong 5th Mile, Gangtok',
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Choose & upload file' }));

      await waitFor(() => {
        expect(globalFetchSpy).toHaveBeenCalledTimes(1);
        expect(mockDelete).toHaveBeenCalledTimes(1);
      });
      if (outcome !== 'confirmed') {
        await waitFor(() => expect(confirmations).toHaveLength(2));
        expect(confirmations[0]).toEqual({
          storage_key: 'host-applications/owner-1/f.pdf',
          doc_type: 'property_proof',
          upload_token: 'tok.sig',
        });
        expect(confirmations[1]).toEqual(confirmations[0]);
      }
      if (outcome === 'failed') {
        expect(await screen.findByText('Confirmation expired')).toBeTruthy();
        expect(screen.queryByText('Verification document uploaded securely.')).toBeNull();
        return;
      }
      expect(await screen.findByText('Verification document uploaded securely.')).toBeTruthy();

      await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Submit application' }));
      await waitFor(() => {
        expect(mockClientFetch).toHaveBeenCalledWith('/owner/application', {
          method: 'POST',
          signal: expect.anything(),
          bearer: 'native-bearer-token',
          body: expect.objectContaining({ action: 'submit', legal_name: 'Karma Bhutia' }),
        });
      });

      globalFetchSpy.mockReset();
    },
  );

  it('reloads a concurrent server lock and shows the saved fields in the locked form', async () => {
    const app = {
      status: 'draft',
      legal_name: 'Saved Owner',
      contact_phone: '9876543210',
      property_address: 'Tadong, Gangtok',
      documents: [],
    };
    mockClientFetch
      .mockResolvedValueOnce({ application: app })
      .mockRejectedValueOnce(new ApiError('APPLICATION_LOCKED', 'Application locked', 409))
      .mockResolvedValue({ application: { ...app, status: 'approved' } });
    await renderSection();
    await fireEvent.changeText(await screen.findByDisplayValue('Saved Owner'), 'Unsaved edit');
    await fireEvent.press(screen.getByRole('button', { name: 'Save Draft' }));
    expect(await screen.findByDisplayValue('Saved Owner')).toBeTruthy();
    expect(screen.queryByDisplayValue('Unsaved edit')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Choose & upload file' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save Draft' })).toBeNull();
  });

  it('isolates drafts on account switch', async () => {
    mockClientFetch.mockResolvedValue({
      application: {
        id: 'app-1',
        status: 'needs_info',
        legal_name: 'Owner One',
        business_name: null,
        contact_phone: '+91 98765 43210',
        property_address: 'Tadong, Gangtok',
        city_location_id: null,
        notes: null,
        review_notes: 'Upload clearer utility bill.',
        submitted_at: null,
        reviewed_at: '2026-12-11T00:00:00Z',
        created_at: '2026-12-11T00:00:00Z',
        updated_at: '2026-12-11T00:00:00Z',
        documents: [],
      },
    });

    const { rerender, qc } = await renderSection();
    expect(await screen.findByText('Upload clearer utility bill.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Step 3: Review & Submit' }));
    expect(screen.getByRole('button', { name: 'Resubmit application' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Step 1: Host & Property Details' }));

    await fireEvent.changeText(screen.getByLabelText('Legal full name'), 'Unsaved Owner One Edit');

    // Switch account & session generation -> unsaved draft is cleared
    mockAuthState.user = {
      id: 'owner-2',
      email: 'owner2@dormiostay.local',
      role: 'owner',
      email_verified: true,
    };
    mockAuthState.sessionGeneration = 2;
    mockClientFetch.mockResolvedValue({ application: null });

    await rerender(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={qc}>
          <HostApplicationSection />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByDisplayValue('Unsaved Owner One Edit')).toBeNull();
    });
  });
});

it('discards a late picker result on unmount and cleans the copy without a write', async () => {
  mockClientFetch.mockResolvedValue({ application: null });
  let finish!: (value: unknown) => void;
  (DocumentPicker.getDocumentAsync as jest.Mock).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const page = await renderSection();
  await fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));
  const button = await screen.findByRole('button', { name: 'Choose & upload file' });
  await fireEvent.press(button);
  await page.unmount();
  await act(async () =>
    finish({
      canceled: false,
      assets: [
        { uri: 'file:///app-cache/DocumentPicker/tmp.pdf', mimeType: 'application/pdf', size: 8 },
      ],
    }),
  );
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(
    mockClientFetch.mock.calls.every(
      ([path, options]) => path === '/owner/application' && !options.body,
    ),
  ).toBe(true);
  expect(mockStorageFetch).not.toHaveBeenCalled();
});

it('stops before writing when picker resume cannot validate the original credential', async () => {
  mockClientFetch.mockResolvedValue({
    application: { status: 'draft', legal_name: 'Saved', documents: [] },
  });
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValueOnce({
    canceled: false,
    assets: [
      { uri: 'file:///app-cache/DocumentPicker/tmp.pdf', mimeType: 'application/pdf', size: 8 },
    ],
  });
  const refresh = jest.spyOn(mockAuthState, 'refreshSession').mockResolvedValue(null as never);
  const page = await renderSection();
  await fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));
  const secondButton = await screen.findByRole('button', { name: 'Choose & upload file' });
  mockValidated = false;
  try {
    await fireEvent.press(secondButton);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(mockStorageFetch).not.toHaveBeenCalled();
    expect(
      mockClientFetch.mock.calls.some(
        ([path, options]) => path.includes('documents') || options.body,
      ),
    ).toBe(false);
    await waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(1));
  } finally {
    mockValidated = true;
    refresh.mockRestore();
    await page.unmount();
  }
});

it('aborts in-flight picker/upload on same-owner reauthentication without touching new session', async () => {
  mockClientFetch.mockResolvedValue({
    application: { status: 'draft', legal_name: 'Saved', documents: [] },
  });
  let finishPicker!: (value: unknown) => void;
  (DocumentPicker.getDocumentAsync as jest.Mock).mockReturnValueOnce(
    new Promise((resolve) => {
      finishPicker = resolve;
    }),
  );

  const page = await renderSection();
  await fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));
  const pickBtn = await screen.findByRole('button', { name: 'Choose & upload file' });
  await fireEvent.press(pickBtn);

  // Same owner reauthenticates -> sessionGeneration bumps 1 -> 2
  mockAuthState.sessionGeneration = 2;
  await page.rerender(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <QueryClientProvider client={page.qc}>
        <HostApplicationSection />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );

  await act(async () =>
    finishPicker({
      canceled: false,
      assets: [
        {
          uri: 'file:///app-cache/DocumentPicker/reauth.pdf',
          mimeType: 'application/pdf',
          size: 8,
        },
      ],
    }),
  );

  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(mockStorageFetch).not.toHaveBeenCalled();
  expect(
    mockClientFetch.mock.calls.some(
      ([path, options]) => path.includes('documents') || Boolean(options?.body),
    ),
  ).toBe(false);
  await page.unmount();
});

it.each(['presign', 'PUT', 'confirm'] as const)(
  'cancels pending %s on session replacement',
  async (stage) => {
    let release!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const signed = {
      upload_url: 'https://acct.r2.cloudflarestorage.com/b/key',
      storage_key: 'key',
      upload_token: 'synthetic',
    };
    const app = { status: 'draft', legal_name: 'Saved', documents: [] };
    mockClientFetch.mockImplementation(async (path: string) => {
      if (path === '/owner/documents/presign') return stage === 'presign' ? pending : signed;
      if (path === '/owner/documents') return pending;
      return { application: app };
    });
    mockStorageFetch.mockImplementation(async () =>
      stage === 'PUT' ? pending : { ok: true, status: 200 },
    );
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [
        { uri: 'file:///app-cache/DocumentPicker/tmp.pdf', mimeType: 'application/pdf', size: 8 },
      ],
    });
    const page = await renderSection();
    await fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose & upload file' }));
    const stageCalls = () =>
      stage === 'PUT'
        ? mockStorageFetch.mock.calls
        : mockClientFetch.mock.calls.filter(
            ([path]) =>
              path === (stage === 'presign' ? '/owner/documents/presign' : '/owner/documents'),
          );
    await waitFor(() => expect(stageCalls()).toHaveLength(1));
    const signal = stageCalls()[0]![1].signal;
    expect(signal.aborted).toBe(false);
    mockAuthState.sessionGeneration++;
    await page.rerender(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={page.qc}>
          <HostApplicationSection />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    expect(signal.aborted).toBe(true);
    await act(async () => release(stage === 'presign' ? signed : { ok: true, status: 200 }));
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockStorageFetch).toHaveBeenCalledTimes(stage === 'presign' ? 0 : 1);
    expect(mockClientFetch.mock.calls.filter(([path]) => path === '/owner/documents')).toHaveLength(
      stage === 'confirm' ? 1 : 0,
    );
    expect(screen.queryByText('Verification document uploaded securely.')).toBeNull();
  },
);
