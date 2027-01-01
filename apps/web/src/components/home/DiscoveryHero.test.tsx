import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampOverlayOpacity, type PublicHomeHeroTheme } from '../../lib/home-hero-api';
import { DiscoveryHero } from './DiscoveryHero';

const IMG_URL =
  'https://res.cloudinary.com/dormiostay-test/image/upload/f_auto,q_auto/dormiostay/home-hero/hero1.jpg';
const POSTER_URL =
  'https://res.cloudinary.com/dormiostay-test/image/upload/f_auto,q_auto/dormiostay/home-hero/poster1.webp';
const VIDEO_URL =
  'https://res.cloudinary.com/dormiostay-test/video/upload/f_mp4,q_auto,vc_h264,ac_none/dormiostay/home-hero/loop1.mp4';

function mockHeroApis(theme: PublicHomeHeroTheme | null, status = 200) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/api/v1/public/home-hero')) {
      return Promise.resolve(
        status === 200
          ? new Response(JSON.stringify({ theme }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          : new Response(JSON.stringify({ detail: 'error' }), { status }),
      );
    }
    return Promise.resolve(
      new Response(JSON.stringify({ items: [], total: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
}

function mockMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function renderHero() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DiscoveryHero />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DiscoveryHero dynamic seasonal themes', () => {
  it('clamps overlay_opacity between 0.20 and 0.75', () => {
    expect(clampOverlayOpacity(0.05)).toBe(0.2);
    expect(clampOverlayOpacity(0.95)).toBe(0.75);
    expect(clampOverlayOpacity(0.5)).toBe(0.5);
    expect(clampOverlayOpacity(null)).toBe(0.42);
  });

  it('keeps default hero background and hides optional chips when theme is null or fails', async () => {
    mockMatchMedia(false);
    mockHeroApis(null);
    const { container, unmount } = renderHero();
    await waitFor(() => {
      expect(container.querySelector('img[src="/assets/hero-bg.webp"]')).toBeTruthy();
    });
    expect(screen.queryByTestId('hero-theme-badge')).toBeNull();
    expect(screen.queryByTestId('hero-theme-greeting')).toBeNull();
    expect(screen.queryByTestId('hero-theme-scrim')).toBeNull();
    unmount();

    mockHeroApis(null, 500);
    const failed = renderHero();
    await waitFor(() => {
      expect(failed.container.querySelector('img[src="/assets/hero-bg.webp"]')).toBeTruthy();
    });
    expect(screen.queryByTestId('hero-theme-scrim')).toBeNull();
  });

  it('renders image theme, greeting, badge, clamped scrim, and falls back on image error', async () => {
    mockMatchMedia(false);
    mockHeroApis({
      id: 't1',
      title: 'New Year 2027',
      media_type: 'image',
      effective_media_url: IMG_URL,
      effective_poster_url: null,
      greeting_prefix: 'Happy New Year',
      badge_text: '2027',
      overlay_opacity: 0.99,
      target_platform: 'all',
      starts_at: null,
      ends_at: null,
      priority: 10,
      updated_at: '2027-01-01T00:00:00Z',
    });

    const { container } = renderHero();
    const img = await waitFor(() => {
      const el = container.querySelector(`img[src="${IMG_URL}"]`);
      expect(el).toBeTruthy();
      return el as HTMLImageElement;
    });
    expect(screen.getByTestId('hero-theme-greeting')).toHaveTextContent('Happy New Year');
    expect(screen.getByTestId('hero-theme-badge')).toHaveTextContent('2027');
    expect(screen.getByTestId('hero-theme-scrim').getAttribute('style')).toContain('0.75');

    fireEvent.error(img);
    await waitFor(() => {
      expect(container.querySelector(`img[src="${IMG_URL}"]`)).toBeNull();
    });
    expect(screen.queryByTestId('hero-theme-scrim')).toBeNull();
  });

  it('renders muted looping video with poster fade-in on canPlay', async () => {
    mockMatchMedia(false);
    mockHeroApis({
      id: 'v1',
      title: 'Winter Snow',
      media_type: 'video',
      effective_media_url: VIDEO_URL,
      effective_poster_url: POSTER_URL,
      greeting_prefix: null,
      badge_text: null,
      overlay_opacity: 0.45,
      target_platform: 'web',
      starts_at: null,
      ends_at: null,
      priority: 5,
      updated_at: '2027-01-01T00:00:00Z',
    });

    const { container } = renderHero();
    const video = await waitFor(() => {
      const el = container.querySelector(`video[src="${VIDEO_URL}"]`);
      expect(el).toBeTruthy();
      return el as HTMLVideoElement;
    });
    expect(container.querySelector(`img[src="${POSTER_URL}"]`)).toBeTruthy();
    expect(video.muted).toBe(true);
    expect(video.loop).toBe(true);
    expect(video.getAttribute('playsinline')).not.toBeNull();
    expect(video.className).toContain('opacity-0');
    expect(screen.queryByTestId('hero-theme-greeting')).toBeNull();
    expect(screen.queryByTestId('hero-theme-badge')).toBeNull();

    fireEvent.canPlay(video);
    await waitFor(() => {
      expect(video.className).toContain('opacity-100');
    });
  });

  it('shows only poster image when prefers-reduced-motion is enabled', async () => {
    mockMatchMedia(true);
    mockHeroApis({
      id: 'v2',
      title: 'Winter Snow',
      media_type: 'video',
      effective_media_url: VIDEO_URL,
      effective_poster_url: POSTER_URL,
      greeting_prefix: null,
      badge_text: null,
      overlay_opacity: 0.42,
      target_platform: 'all',
      starts_at: null,
      ends_at: null,
      priority: 5,
      updated_at: '2027-01-01T00:00:00Z',
    });

    const { container } = renderHero();
    await waitFor(() => {
      expect(container.querySelector(`img[src="${POSTER_URL}"]`)).toBeTruthy();
    });
    expect(container.querySelector('video')).toBeNull();
  });

  it('sets DOM muted/defaultMuted, calls play(), stacks video above poster, and fades in on loadedData', async () => {
    mockMatchMedia(false);
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    mockHeroApis({
      id: 'v3',
      title: 'New Year 2027',
      media_type: 'video',
      effective_media_url: VIDEO_URL,
      effective_poster_url: POSTER_URL,
      greeting_prefix: 'Happy New Year',
      badge_text: '2027',
      overlay_opacity: 0.46,
      target_platform: 'all',
      starts_at: null,
      ends_at: null,
      priority: 10,
      updated_at: '2027-01-01T00:00:00Z',
    });

    const { container } = renderHero();
    const video = await waitFor(() => {
      const el = container.querySelector(`video[src="${VIDEO_URL}"]`);
      expect(el).toBeTruthy();
      return el as HTMLVideoElement;
    });
    const poster = container.querySelector(`img[src="${POSTER_URL}"]`) as HTMLImageElement;
    const scrim = screen.getByTestId('hero-theme-scrim');

    expect(video.defaultMuted).toBe(true);
    expect(video.muted).toBe(true);
    expect(playSpy).toHaveBeenCalled();
    expect(poster.className).toContain('z-[1]');
    expect(video.className).toContain('z-[2]');
    expect(scrim.className).toContain('z-[3]');
    expect(video.getAttribute('preload')).toBe('auto');

    fireEvent.loadedData(video);
    await waitFor(() => {
      expect(video.className).toContain('opacity-100');
    });
  });

  it('warns, hides failed video, and keeps poster visible on video error', async () => {
    mockMatchMedia(false);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    mockHeroApis({
      id: 'v4',
      title: 'Broken Clip',
      media_type: 'video',
      effective_media_url: VIDEO_URL,
      effective_poster_url: POSTER_URL,
      greeting_prefix: null,
      badge_text: null,
      overlay_opacity: 0.42,
      target_platform: 'web',
      starts_at: null,
      ends_at: null,
      priority: 1,
      updated_at: '2027-01-01T00:00:00Z',
    });

    const { container } = renderHero();
    const video = await waitFor(() => {
      const el = container.querySelector(`video[src="${VIDEO_URL}"]`);
      expect(el).toBeTruthy();
      return el as HTMLVideoElement;
    });
    fireEvent.error(video);
    await waitFor(() => {
      expect(container.querySelector('video')).toBeNull();
    });
    expect(warnSpy).toHaveBeenCalledWith(
      'Home hero video failed to load.',
      expect.objectContaining({ themeId: 'v4' }),
    );
    expect(container.querySelector(`img[src="${POSTER_URL}"]`)).toBeTruthy();
  });
});
