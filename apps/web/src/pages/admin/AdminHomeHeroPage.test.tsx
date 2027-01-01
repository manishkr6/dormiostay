import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/ui/toast';
import { AuthContext } from '../../lib/auth-store';
import {
  formatIstDateTime,
  istInputToUtcIso,
  utcIsoToIstInput,
  type AdminHomeHeroTheme,
} from '../../lib/home-hero-api';
import { AdminHomeHeroPage } from './AdminHomeHeroPage';

const CLOUD = 'dormiostay-test';
const IMG_URL = `https://res.cloudinary.com/${CLOUD}/image/upload/dormiostay/home-hero/hero1.jpg`;
const POSTER_URL = `https://res.cloudinary.com/${CLOUD}/image/upload/dormiostay/home-hero/poster1.webp`;
const VIDEO_URL = `https://res.cloudinary.com/${CLOUD}/video/upload/dormiostay/home-hero/loop1.mp4`;

function makeTheme(overrides: Partial<AdminHomeHeroTheme> = {}): AdminHomeHeroTheme {
  return {
    id: 'theme-1',
    title: 'New Year 2027',
    media_type: 'image',
    media_url: IMG_URL,
    poster_url: null,
    mobile_media_url: null,
    mobile_poster_url: null,
    greeting_prefix: 'Happy New Year',
    badge_text: '2027',
    overlay_opacity: 0.42,
    target_platform: 'all',
    starts_at: '2026-12-31T18:30:00Z',
    ends_at: '2027-01-05T18:29:00Z',
    priority: 10,
    is_active: true,
    status: 'active_now',
    created_by: 'admin-1',
    updated_by: 'admin-1',
    created_at: '2026-12-30T00:00:00Z',
    updated_at: '2026-12-30T00:00:00Z',
    ...overrides,
  };
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const auth = {
    user: {
      id: 'admin-1',
      email: 'admin@dormiostay.test',
      role: 'admin' as const,
      email_verified: true,
      status: 'active' as const,
    },
    isAuthenticated: true,
    isLoading: false,
    authResolved: true,
    sessionError: null,
    adminMfaRequired: false,
    refreshSession: vi.fn(),
    setUser: vi.fn(),
    clearSession: vi.fn(),
  };
  return render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth as never}>
        <ToastProvider>
          <AdminHomeHeroPage />
        </ToastProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AdminHomeHeroPage', () => {
  it('converts IST datetime-local inputs accurately to UTC ISO and back', () => {
    const utc = istInputToUtcIso('2027-01-01T00:00');
    expect(utc).toBe('2026-12-31T18:30:00.000Z');
    expect(utcIsoToIstInput(utc)).toBe('2027-01-01T00:00');
    expect(istInputToUtcIso('')).toBeNull();
    expect(formatIstDateTime(utc)).toContain('IST');
  });

  it('lists all four theme status badges, supports active toggle and soft-delete confirmation', async () => {
    const user = userEvent.setup();
    const items = [
      makeTheme({ id: 't1', title: 'Live Theme', status: 'active_now', is_active: true }),
      makeTheme({
        id: 't2',
        title: 'Future Theme',
        status: 'scheduled',
        is_active: true,
        media_type: 'video',
        media_url: VIDEO_URL,
        poster_url: POSTER_URL,
      }),
      makeTheme({ id: 't3', title: 'Old Theme', status: 'expired', is_active: true }),
      makeTheme({ id: 't4', title: 'Paused Theme', status: 'inactive', is_active: false }),
    ];

    const calls: { method: string; url: string; body?: unknown }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      calls.push({ method, url, body });

      if (url.includes('/api/v1/auth/csrf')) {
        return Promise.resolve(
          new Response(JSON.stringify({ token: 'sess.1.abc.def' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.endsWith('/api/v1/admin/home-hero-themes') && method === 'GET') {
        return Promise.resolve(
          new Response(JSON.stringify({ items }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (method === 'PATCH') {
        return Promise.resolve(
          new Response(JSON.stringify({ ...items[0], is_active: false, status: 'inactive' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (method === 'DELETE') {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 't3', deleted_at: '2027-01-01T07:00:00Z' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    });

    renderPage();
    expect(await screen.findByText('Live Theme')).toBeTruthy();
    expect(screen.getByText('Active now')).toBeTruthy();
    expect(screen.getByText('Scheduled')).toBeTruthy();
    expect(screen.getByText('Expired')).toBeTruthy();
    expect(screen.getByText('Inactive')).toBeTruthy();
    expect(screen.getByLabelText('Video theme')).toBeTruthy();

    // Toggle Active on Live Theme
    const switches = screen.getAllByRole('switch');
    await user.click(switches[0]!);
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/t1'))).toBe(true);
    });
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ is_active: false });

    // Soft delete Old Theme with confirmation modal
    await user.click(screen.getByRole('button', { name: 'Delete Old Theme' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm delete' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/t3'))).toBe(true);
    });
  });

  it('sends exact signed FormData fields to Cloudinary, validates video poster and schedule, and clears nullable fields with null on PATCH', async () => {
    const user = userEvent.setup();
    const sentFormData: FormData[] = [];
    const apiCalls: { method: string; url: string; body?: unknown }[] = [];

    class MockXHR {
      upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      status = 200;
      responseText = '';
      withCredentials = false;
      url = '';
      open(_method: string, url: string) {
        this.url = url;
      }
      send(body: FormData) {
        sentFormData.push(body);
        const isVideo = this.url.includes('/video/upload');
        this.responseText = JSON.stringify({
          public_id: `dormiostay/home-hero/${isVideo ? 'loop1' : 'poster1'}`,
          secure_url: isVideo ? VIDEO_URL : POSTER_URL,
        });
        this.onload?.();
      }
      abort() {}
    }
    vi.stubGlobal('XMLHttpRequest', MockXHR as unknown as typeof XMLHttpRequest);

    const existing = makeTheme({
      id: 'edit-1',
      title: 'Editable Theme',
      greeting_prefix: 'Welcome',
      badge_text: '2027',
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      apiCalls.push({ method, url, body });

      if (url.includes('/api/v1/auth/csrf')) {
        return Promise.resolve(
          new Response(JSON.stringify({ token: 'sess.1.abc.def' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.endsWith('/api/v1/admin/home-hero-themes') && method === 'GET') {
        return Promise.resolve(
          new Response(JSON.stringify({ items: [existing] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.endsWith('/upload-params')) {
        const isVideo = (body as { media_type?: string })?.media_type === 'video';
        return Promise.resolve(
          new Response(
            JSON.stringify({
              cloud_name: CLOUD,
              api_key: '123456',
              timestamp: 1798700000,
              signature: 'sig123',
              upload_url: `https://api.cloudinary.com/v1_1/${CLOUD}/${isVideo ? 'video' : 'image'}/upload`,
              folder: 'dormiostay/home-hero',
              public_id: isVideo ? 'loop1' : 'poster1',
              expected_public_id: `dormiostay/home-hero/${isVideo ? 'loop1' : 'poster1'}`,
              resource_type: isVideo ? 'video' : 'image',
              allowed_formats: isVideo ? ['mp4', 'webm'] : ['jpg', 'png', 'webp'],
              max_file_size: isVideo ? 15 * 1024 * 1024 : 5 * 1024 * 1024,
              delivery_transform: isVideo ? 'f_mp4,q_auto,vc_h264,ac_none' : 'f_auto,q_auto',
              expires_in: 300,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (method === 'POST' && url.endsWith('/home-hero-themes')) {
        return Promise.resolve(
          new Response(JSON.stringify(makeTheme({ id: 'created-1' })), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (method === 'PATCH' && url.endsWith('/edit-1')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ...existing, greeting_prefix: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    });

    renderPage();
    await screen.findByText('Editable Theme');

    // Open New theme drawer, switch to video, upload video only -> blocked without poster
    await user.click(screen.getByRole('button', { name: /New theme/i }));
    await user.type(screen.getByLabelText(/Title/i), 'Winter Clip');
    await user.click(screen.getByRole('radio', { name: /Looping Video/i }));

    const videoFile = new File(['video'], 'loop.mp4', { type: 'video/mp4' });
    fireEvent.change(screen.getByLabelText(/Primary video/i), { target: { files: [videoFile] } });
    await waitFor(() => expect(sentFormData.length).toBe(1));
    const fd = sentFormData[0]!;
    expect(fd.get('api_key')).toBe('123456');
    expect(fd.get('timestamp')).toBe('1798700000');
    expect(fd.get('signature')).toBe('sig123');
    expect(fd.get('folder')).toBe('dormiostay/home-hero');
    expect(fd.get('public_id')).toBe('loop1');
    expect(fd.get('allowed_formats')).toBe('mp4,webm');
    expect(fd.get('overwrite')).toBe('false');
    expect(fd.get('unique_filename')).toBe('false');
    expect(fd.get('use_filename')).toBe('false');

    await user.click(screen.getByRole('button', { name: 'Create theme' }));
    expect(await screen.findByText(/poster image is required/i)).toBeTruthy();

    // Upload poster, enter invalid schedule window -> blocked
    const posterFile = new File(['img'], 'poster.webp', { type: 'image/webp' });
    fireEvent.change(screen.getByLabelText(/Poster image/i), { target: { files: [posterFile] } });
    await waitFor(() => expect(sentFormData.length).toBe(2));
    fireEvent.change(screen.getByLabelText(/Starts at/i), {
      target: { value: '2027-01-05T10:00' },
    });
    fireEvent.change(screen.getByLabelText(/Ends at/i), {
      target: { value: '2027-01-04T10:00' },
    });
    await user.click(screen.getByRole('button', { name: 'Create theme' }));
    expect(await screen.findByText(/End date\/time must be later/i)).toBeTruthy();

    // Fix schedule and submit -> verify IST->UTC conversion
    fireEvent.change(screen.getByLabelText(/Ends at/i), {
      target: { value: '2027-01-06T10:00' },
    });
    await user.click(screen.getByRole('button', { name: 'Create theme' }));
    await waitFor(() => {
      expect(apiCalls.some((c) => c.method === 'POST' && c.url.endsWith('/home-hero-themes'))).toBe(
        true,
      );
    });
    const postBody = apiCalls.find(
      (c) => c.method === 'POST' && c.url.endsWith('/home-hero-themes'),
    )?.body as Record<string, unknown>;
    expect(postBody.starts_at).toBe('2027-01-05T04:30:00.000Z');
    expect(postBody.ends_at).toBe('2027-01-06T04:30:00.000Z');
    expect(postBody.media_url).toBe(VIDEO_URL);
    expect(postBody.poster_url).toBe(POSTER_URL);

    // Edit existing theme and clear greeting_prefix -> sends explicit null on PATCH
    await user.click(screen.getByRole('button', { name: 'Edit Editable Theme' }));
    const greetingInput = await screen.findByLabelText(/Greeting prefix/i);
    await user.clear(greetingInput);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(apiCalls.some((c) => c.method === 'PATCH' && c.url.endsWith('/edit-1'))).toBe(true);
    });
    const patchBody = apiCalls.find((c) => c.method === 'PATCH' && c.url.endsWith('/edit-1'))
      ?.body as Record<string, unknown>;
    expect(patchBody.greeting_prefix).toBeNull();
  });
});
