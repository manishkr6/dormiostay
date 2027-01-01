import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import { z } from 'zod';
import { apiClient } from './client';
import { useDiscoveryQueryClient } from './public-discovery-api';

export const HERO_OVERLAY_MIN = 0.2;
export const HERO_OVERLAY_MAX = 0.75;
export const HERO_OVERLAY_DEFAULT = 0.42;

const CACHE_FILE_NAME = 'home-hero-theme.json';

export function isHttpsUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/\S+$/i.test(value.trim());
}

export function clampOverlayOpacity(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return HERO_OVERLAY_DEFAULT;
  return Math.min(HERO_OVERLAY_MAX, Math.max(HERO_OVERLAY_MIN, value));
}

const httpsUrlSchema = z.string().trim().refine(isHttpsUrl, {
  message: 'Expected HTTPS URL',
});

export const publicHomeHeroThemeSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  media_type: z.enum(['image', 'video']),
  effective_media_url: httpsUrlSchema,
  effective_poster_url: httpsUrlSchema.nullable(),
  greeting_prefix: z.string().nullable(),
  badge_text: z.string().nullable(),
  overlay_opacity: z.number().finite().transform(clampOverlayOpacity),
  target_platform: z.enum(['all', 'web', 'mobile']),
  starts_at: z.string().nullable(),
  ends_at: z.string().nullable(),
  priority: z.number().int(),
  updated_at: z.string(),
});

const publicHomeHeroResponseSchema = z.object({
  theme: publicHomeHeroThemeSchema.nullable(),
});

export type PublicHomeHeroTheme = z.infer<typeof publicHomeHeroThemeSchema>;

function getCacheFile(): File | null {
  try {
    return new File(Paths.cache, CACHE_FILE_NAME);
  } catch {
    return null;
  }
}

/** Read and strictly validate the cached public hero theme, or null if absent/corrupt. */
export function readCachedHomeHeroTheme(): PublicHomeHeroTheme | null {
  const file = getCacheFile();
  if (!file) return null;
  try {
    if (!file.exists) return null;
    const raw = file.textSync();
    const parsed = JSON.parse(raw) as unknown;
    const result = publicHomeHeroThemeSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function writeCachedHomeHeroTheme(theme: PublicHomeHeroTheme): void {
  const file = getCacheFile();
  if (!file) return;
  try {
    file.write(JSON.stringify(theme));
  } catch {
    // Cache writes are best-effort; never interrupt Home rendering.
  }
}

export function clearCachedHomeHeroTheme(): void {
  const file = getCacheFile();
  if (!file) return;
  try {
    if (file.exists) file.delete();
  } catch {
    // Best-effort cleanup.
  }
}

export async function fetchPublicHomeHero(
  signal?: AbortSignal,
): Promise<PublicHomeHeroTheme | null> {
  const raw = await apiClient<unknown>('/public/home-hero?platform=mobile', {
    skipAuth: true,
    ...(signal ? { signal } : {}),
  });
  const parsed = publicHomeHeroResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error('Invalid home hero response payload.');
  }
  const theme = parsed.data.theme;
  if (theme === null) {
    clearCachedHomeHeroTheme();
    return null;
  }
  writeCachedHomeHeroTheme(theme);
  return theme;
}

/**
 * Hydrates from the on-device `expo-file-system` cache immediately to prevent flashing back
 * to the default hero image on repeat launches, then revalidates against the public API.
 */
export function usePublicHomeHero(): { theme: PublicHomeHeroTheme | null; isLoading: boolean } {
  const queryClient = useDiscoveryQueryClient();
  const [cachedTheme] = useState<PublicHomeHeroTheme | null>(() => readCachedHomeHeroTheme());
  const query = useQuery(
    {
      queryKey: ['public', 'home-hero', 'mobile'],
      queryFn: ({ signal }) => fetchPublicHomeHero(signal),
      staleTime: 5 * 60_000,
      retry: false,
    },
    queryClient,
  );

  useEffect(() => {
    if (query.isSuccess && query.data === null) {
      clearCachedHomeHeroTheme();
    }
  }, [query.isSuccess, query.data]);

  if (query.isSuccess) {
    return { theme: query.data, isLoading: false };
  }
  return { theme: cachedTheme, isLoading: query.isLoading };
}
