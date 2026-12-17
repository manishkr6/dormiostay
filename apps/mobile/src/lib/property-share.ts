// T-27M native sharing. The canonical public property URL is built from the app variant's first
// approved Web host in `action-hosts.json` (the same per-variant allowlist that registers the
// verified app-link domains), so no separate origin variable exists to drift. Rich previews
// (T-54) are not used yet; the canonical page itself is shared.
import Constants from 'expo-constants';
import { Share } from 'react-native';
import { isValidPropertySlug } from '../../../property-detail';
import actionHosts from './action-hosts.json';

export function canonicalPropertyUrl(
  slug: string,
  scheme: unknown = Constants.expoConfig?.scheme,
): string | null {
  if (!isValidPropertySlug(slug) || typeof scheme !== 'string') return null;
  const hosts = (actionHosts as Record<string, string[] | undefined>)[scheme];
  const host = hosts?.[0];
  return host ? `https://${host}/property/${slug}` : null;
}

export type ShareResult = 'shared' | 'dismissed' | 'unavailable' | 'failed';

/** Opens the native share sheet with the canonical URL; never shares anything private. */
export async function shareProperty(slug: string, name: string): Promise<ShareResult> {
  const url = canonicalPropertyUrl(slug);
  if (!url) return 'unavailable';
  try {
    const result = await Share.share(
      // iOS uses `url`; Android shares `message`, so the URL is included there too.
      { title: name, message: `${name} on DormioStay: ${url}`, url },
      { dialogTitle: `Share ${name}`, subject: `${name} on DormioStay` },
    );
    return result.action === Share.dismissedAction ? 'dismissed' : 'shared';
  } catch {
    return 'failed';
  }
}
