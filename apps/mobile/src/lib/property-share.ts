// T-27M native sharing. The canonical public property URL is built from the app variant's first
// approved Web host in `action-hosts.json` (the same per-variant allowlist that registers the
// verified app-link domains), so no separate origin variable exists to drift. Rich previews
// (T-54) are not used yet; the canonical page itself is shared.
import Constants from 'expo-constants';
import { Share } from 'react-native';
import { isValidPropertySlug } from '../../../property-detail';
import actionHosts from './action-hosts.json';

function webOrigin(scheme: unknown): string | null {
  if (typeof scheme !== 'string') return null;
  const host = (actionHosts as Record<string, string[] | undefined>)[scheme]?.[0];
  return host ? `https://${host}` : null;
}

export function canonicalPropertyUrl(
  slug: string,
  scheme: unknown = Constants.expoConfig?.scheme,
): string | null {
  const origin = webOrigin(scheme);
  return origin && isValidPropertySlug(slug) ? `${origin}/property/${slug}` : null;
}

export type ShareResult = 'shared' | 'dismissed' | 'unavailable' | 'failed';

/** Opens the native share sheet with the canonical URL; never shares anything private. */
export async function shareProperty(slug: string, name: string): Promise<ShareResult> {
  const url = canonicalPropertyUrl(slug);
  return url ? share(url, name, `${name} on DormioStay`) : 'unavailable';
}

/** Shares the DormioStay homepage with someone who may know a PG in the area. */
export async function shareApp(area: string): Promise<ShareResult> {
  const url = webOrigin(Constants.expoConfig?.scheme);
  return url
    ? share(url, 'DormioStay', `Know a PG in ${area}? Owners can list it on DormioStay`)
    : 'unavailable';
}

async function share(url: string, name: string, text: string): Promise<ShareResult> {
  try {
    const result = await Share.share(
      // iOS uses `url`; Android shares `message`, so the URL is included there too.
      { title: name, message: `${text}: ${url}`, url },
      { dialogTitle: `Share ${name}`, subject: text },
    );
    return result.action === Share.dismissedAction ? 'dismissed' : 'shared';
  } catch {
    return 'failed';
  }
}
