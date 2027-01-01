import React from 'react';
import { AccessibilityInfo, AppState, StyleSheet } from 'react-native';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useVideoPlayer } from 'expo-video';
import '../test-support/query-notifications';

const mockCacheStore = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  File: class MockFile {
    private key: string;
    constructor(dir: string, name: string) {
      this.key = `${dir}/${name}`;
    }
    get exists(): boolean {
      return mockCacheStore.has(this.key);
    }
    textSync(): string {
      const value = mockCacheStore.get(this.key);
      if (value === undefined) throw new Error('missing');
      return value;
    }
    write(content: string): void {
      mockCacheStore.set(this.key, content);
    }
    delete(): void {
      mockCacheStore.delete(this.key);
    }
  },
}));

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useFocusEffect: () => undefined,
}));

import {
  clampOverlayOpacity,
  clearCachedHomeHeroTheme,
  fetchPublicHomeHero,
  publicHomeHeroThemeSchema,
  readCachedHomeHeroTheme,
  writeCachedHomeHeroTheme,
  type PublicHomeHeroTheme,
} from '../lib/home-hero-api';
import { HomeHero } from '../components/home-hero';

const IMG_URL =
  'https://res.cloudinary.com/dormiostay-test/image/upload/f_auto,q_auto/dormiostay/home-hero/hero1.jpg';
const POSTER_URL =
  'https://res.cloudinary.com/dormiostay-test/image/upload/f_auto,q_auto/dormiostay/home-hero/poster1.webp';
const VIDEO_URL =
  'https://res.cloudinary.com/dormiostay-test/video/upload/f_auto,q_auto,vc_h264,ac_none/dormiostay/home-hero/loop1.mp4';

const makeTheme = (overrides: Partial<PublicHomeHeroTheme> = {}): PublicHomeHeroTheme => ({
  id: 'theme-1',
  title: 'New Year 2027',
  media_type: 'image',
  effective_media_url: IMG_URL,
  effective_poster_url: null,
  greeting_prefix: 'Happy New Year',
  badge_text: '2027',
  overlay_opacity: 0.42,
  target_platform: 'all',
  starts_at: null,
  ends_at: null,
  priority: 10,
  updated_at: '2027-01-01T00:00:00Z',
  ...overrides,
});

const renderHero = (props: Partial<React.ComponentProps<typeof HomeHero>> = {}) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <HomeHero onOpenSearch={jest.fn()} {...props} />
    </QueryClientProvider>,
  );

let reduceMotionListener: ((enabled: boolean) => void) | null = null;
let appStateListener: ((state: string) => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  mockCacheStore.clear();
  reduceMotionListener = null;
  appStateListener = null;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((
    event: string,
    cb: (enabled: boolean) => void,
  ) => {
    if (event === 'reduceMotionChanged') reduceMotionListener = cb;
    return { remove: jest.fn() };
  }) as unknown as typeof AccessibilityInfo.addEventListener);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    event: string,
    cb: (state: string) => void,
  ) => {
    if (event === 'change') appStateListener = cb;
    return { remove: jest.fn() };
  }) as unknown as typeof AppState.addEventListener);
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('home-hero-api validation & file cache', () => {
  it('clamps overlay_opacity and rejects non-https URLs', () => {
    expect(clampOverlayOpacity(0.05)).toBe(0.2);
    expect(clampOverlayOpacity(0.95)).toBe(0.75);
    expect(clampOverlayOpacity(null)).toBe(0.42);
    expect(
      publicHomeHeroThemeSchema.safeParse({
        ...makeTheme(),
        effective_media_url: 'http://bad.test/a.jpg',
      }).success,
    ).toBe(false);
    expect(
      publicHomeHeroThemeSchema.safeParse({
        ...makeTheme(),
        effective_media_url: 'javascript:alert(1)',
      }).success,
    ).toBe(false);
  });

  it('persists valid theme, rejects corrupt cache, and clears cache when API returns null', async () => {
    const theme = makeTheme();
    writeCachedHomeHeroTheme(theme);
    expect(readCachedHomeHeroTheme()?.id).toBe(theme.id);

    mockCacheStore.set('file:///cache/home-hero-theme.json', '{not valid json');
    expect(readCachedHomeHeroTheme()).toBeNull();

    writeCachedHomeHeroTheme(theme);
    mockApiClient.mockResolvedValueOnce({ theme: null });
    expect(await fetchPublicHomeHero()).toBeNull();
    expect(readCachedHomeHeroTheme()).toBeNull();

    clearCachedHomeHeroTheme();
    expect(readCachedHomeHeroTheme()).toBeNull();
  });
});

describe('HomeHero dynamic media & Option B guardrails', () => {
  it('renders bundled fallback image and default greeting when theme is null', async () => {
    await renderHero({ theme: null });
    expect(screen.getByTestId('home-hero-fallback-image')).toBeTruthy();
    expect(screen.queryByTestId('home-hero-remote-image')).toBeNull();
    expect(screen.queryByTestId('home-hero-badge')).toBeNull();
    expect(screen.getByText('Hello there')).toBeTruthy();
    const scrim = StyleSheet.flatten(screen.getByTestId('home-hero-scrim').props.style);
    expect(scrim.backgroundColor).not.toBe('transparent');
    expect(scrim.backgroundColor).toContain('rgba(30,27,75,');
  });

  it('renders image theme, greeting_prefix, non-transparent badge pill, and falls back on error', async () => {
    const theme = makeTheme({ overlay_opacity: 0.99 });
    await renderHero({ theme });
    expect(screen.getByText('Happy New Year')).toBeTruthy();
    const badge = screen.getByTestId('home-hero-badge');
    const badgeStyle = StyleSheet.flatten(badge.props.style);
    expect(badgeStyle.backgroundColor).not.toBe('transparent');
    expect(badgeStyle.borderWidth).toBe(1);
    expect(screen.getByText('2027')).toBeTruthy();

    const remoteImg = screen.getByTestId('home-hero-remote-image');
    expect(remoteImg.props.contentFit).toBe('cover');
    await act(async () => {
      (remoteImg.props.onError as ((event: unknown) => void) | undefined)?.({
        nativeEvent: { error: 'load failed' },
      });
    });
    await waitFor(() => expect(screen.queryByTestId('home-hero-remote-image')).toBeNull());
    expect(screen.getByTestId('home-hero-fallback-image')).toBeTruthy();
  });

  it('plays muted looping video without controls over poster and fades in on first frame', async () => {
    const theme = makeTheme({
      media_type: 'video',
      effective_media_url: VIDEO_URL,
      effective_poster_url: POSTER_URL,
      greeting_prefix: null,
      badge_text: null,
    });
    await renderHero({ theme, isFocused: true });
    expect(screen.getByTestId('home-hero-poster-image')).toBeTruthy();
    const video = await screen.findByTestId('home-hero-video');
    expect(video.props.contentFit).toBe('cover');
    expect(video.props.nativeControls).toBe(false);
    expect(video.props.allowsPictureInPicture).toBe(false);
    expect(useVideoPlayer).toHaveBeenCalledWith(VIDEO_URL, expect.any(Function));
    const player = (useVideoPlayer as jest.Mock).mock.results[0]!.value as {
      loop: boolean;
      muted: boolean;
      play: jest.Mock;
    };
    expect(player.loop).toBe(true);
    expect(player.muted).toBe(true);
    expect(player.play).toHaveBeenCalled();

    expect(StyleSheet.flatten(screen.getByTestId('home-hero-video-wrap').props.style).opacity).toBe(
      0,
    );
    await act(async () => {
      (video.props.onFirstFrameRender as (() => void) | undefined)?.();
    });
    await waitFor(() =>
      expect(
        StyleSheet.flatten(screen.getByTestId('home-hero-video-wrap').props.style).opacity,
      ).toBe(1),
    );
    expect(screen.queryByTestId('home-hero-badge')).toBeNull();
    expect(screen.getByText('Hello there')).toBeTruthy();
  });

  it('falls back to poster-only when reduced motion is on, blurred, or backgrounded', async () => {
    const theme = makeTheme({
      media_type: 'video',
      effective_media_url: VIDEO_URL,
      effective_poster_url: POSTER_URL,
    });
    const view = await renderHero({ theme, isFocused: true });
    expect(await screen.findByTestId('home-hero-video')).toBeTruthy();

    // Reduced motion enabled
    await act(async () => {
      reduceMotionListener?.(true);
    });
    expect(screen.queryByTestId('home-hero-video')).toBeNull();
    expect(screen.getByTestId('home-hero-poster-image')).toBeTruthy();

    // Reduced motion disabled -> video returns
    await act(async () => {
      reduceMotionListener?.(false);
    });
    expect(await screen.findByTestId('home-hero-video')).toBeTruthy();

    // Backgrounded
    await act(async () => {
      appStateListener?.('background');
    });
    expect(screen.queryByTestId('home-hero-video')).toBeNull();

    // Foregrounded again, then blurred
    await act(async () => {
      appStateListener?.('active');
    });
    expect(await screen.findByTestId('home-hero-video')).toBeTruthy();

    await view.rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <HomeHero onOpenSearch={jest.fn()} theme={theme} isFocused={false} />
      </QueryClientProvider>,
    );
    expect(screen.queryByTestId('home-hero-video')).toBeNull();
    expect(screen.getByTestId('home-hero-poster-image')).toBeTruthy();
  });

  it('preserves flexible auto-sizing container and Option B controls at fontScale 2.0', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const RN = require('react-native') as typeof import('react-native');
    jest
      .spyOn(RN, 'useWindowDimensions')
      .mockReturnValue({ width: 360, height: 800, scale: 3, fontScale: 2 });
    await renderHero({ theme: makeTheme() });
    expect(screen.getByRole('button', { name: 'Search campus or area' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filter stays' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Near Campus' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Single Room' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Meals Incl.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verified' })).toBeTruthy();
  });
});
