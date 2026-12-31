import { parseBbox, serializeBbox } from '../../../discovery-map';
import { parseSearchRouteParams, toSearchRouteParams } from '../../../discovery-search';
import { isValidPropertySlug, normalizeInstitutionId } from '../../../property-detail';
import { isDevelopment } from './config';

const baseRoutes = new Set([
  '/',
  '/search',
  '/help',
  '/auth/login',
  '/auth/signup',
  '/auth/verify-email',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/tenant',
  '/tenant/explore',
  '/tenant/saved',
  '/tenant/visits',
  '/tenant/notifications',
  '/tenant/reports',
  '/tenant/profile',
  '/owner',
  '/owner/properties',
  '/owner/visits',
  '/owner/availability',
  '/owner/account',
  '/owner/notifications',
  '/owner/reports',
]);

/** Report routes (T-32M) are links only in their exact form, which URL parsing would hide. */
const exactRoutes = new Set(['/tenant/reports', '/owner/reports']);

/** Whether an absolute link is written exactly as its host and route, with nothing cleaned up. */
function isExactLink(link: string, url: URL, route: string): boolean {
  const written = link
    .slice(link.indexOf('://') + 3)
    .replace(/^[^/]*/, (host) => host.toLowerCase());
  return written === (url.protocol === 'https:' ? url.hostname + route : route.slice(1));
}

/**
 * Whether the path of a link, as written, holds a percent-encoded character (which could hide a
 * dot or a slash) or a dot segment. `new URL` resolves `/reports/..?` to its parent, so this looks
 * at the raw text, up to the first `?` or `#`. A custom scheme's host is the first segment.
 */
function hasUnsafeRawPath(link: string): boolean {
  const rawPath = (link.split(/[?#]/)[0] ?? '').replace(/^[a-z-]+:\/\//i, '');
  return (
    rawPath.includes('%') || rawPath.split(/[\\/]/).some((part) => part === '.' || part === '..')
  );
}

const ALLOWED_HTTPS_HOSTS = new Set([
  'dormiostay.com',
  'www.dormiostay.com',
  'staging.dormiostay.com',
  'preview.dormiostay.com',
  'development.dormiostay.com',
]);

/**
 * Validates whether a given path is an approved target route.
 * Component Showcase (/showcase) is strictly guarded and allowed only in development.
 */
export function isAllowedRoute(
  route: string,
  isDev: boolean = __DEV__ && isDevelopment(),
): boolean {
  if (route === '/showcase') {
    return isDev;
  }
  return baseRoutes.has(route);
}

export interface PropertyLinkTarget {
  slug: string;
  institutionId: string | null;
  /** Opens the listing at its reviews (T-39). */
  section?: 'reviews';
}

/** The app's internal property route (legacy `/properties/:slug` file route, T-25M callers). */
export function propertyRoute(target: PropertyLinkTarget): string {
  const query = [
    target.institutionId ? `institution_id=${target.institutionId}` : '',
    target.section ? `section=${target.section}` : '',
  ].filter(Boolean);
  return `/properties/${target.slug}${query.length ? `?${query.join('&')}` : ''}`;
}

const REVIEWS_QUERY = 'section=reviews';
const PROPERTY_PATH_RE = /^\/propert(?:y|ies)\/([^/]+)$/;

/**
 * A property path and query, or null when the path is not a property route. Canonical
 * `/property/:slug` and legacy `/properties/:slug` are accepted with a strictly valid slug and at
 * most one well-formed `institution_id`, then at most one `section=reviews`. Any other or repeated parameter (including `preview`)
 * makes the link invalid (`false`): links navigate and never carry authorization.
 */
function hasMalformedPercent(rawQuery: string): boolean {
  const tokens = rawQuery.split('&');
  for (const token of tokens) {
    if (!token) continue;
    try {
      decodeURIComponent(token.replace(/\+/g, ' '));
    } catch {
      return true;
    }
  }
  return false;
}

function sanitizeSearchRoute(search: string): string {
  const query = search.startsWith('?') ? search.slice(1) : search;
  if (!query) return '/search';
  if (hasMalformedPercent(query)) return '/';
  const raw: Record<string, string | string[]> = {};
  const sp = new URLSearchParams(query);
  for (const [k, v] of sp.entries()) {
    const existing = raw[k];
    if (existing === undefined) raw[k] = v;
    else if (Array.isArray(existing)) existing.push(v);
    else raw[k] = [existing, v];
  }
  const parsed = parseSearchRouteParams(raw);
  const canonical = toSearchRouteParams(parsed.params);
  const bbox = sp.get('bbox');
  const parsedBbox = bbox ? parseBbox(bbox) : null;
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(canonical)) {
    if (v !== undefined) out.set(k, v);
  }
  if (parsedBbox) out.set('bbox', serializeBbox(parsedBbox));
  const qs = out.toString();
  return qs ? `/search?${qs}` : '/search';
}

function parsePropertyLink(pathname: string, search: string): PropertyLinkTarget | false | null {
  const match = PROPERTY_PATH_RE.exec(pathname);
  if (!match)
    return pathname.startsWith('/property/') || pathname.startsWith('/properties/') ? false : null;
  const slug = match[1] ?? '';
  if (!isValidPropertySlug(slug)) return false;
  let query = search.startsWith('?') ? search.slice(1) : search;
  let section: Pick<PropertyLinkTarget, 'section'> = {};
  if (query === REVIEWS_QUERY || (query.endsWith(`&${REVIEWS_QUERY}`) && !query.startsWith('&'))) {
    query = query.slice(0, -REVIEWS_QUERY.length).replace(/&$/, '');
    section = { section: 'reviews' };
  }
  if (query === '') return { slug, institutionId: null, ...section };
  const pair = /^institution_id=([^&=]+)$/.exec(query);
  const institutionId = pair ? normalizeInstitutionId(pair[1]) : null;
  if (!institutionId || pair?.[1] !== institutionId) return false;
  return { slug, institutionId, ...section };
}

/** The validated property target of an internal route or incoming link, else null. */
export function propertyLinkTarget(path: string): PropertyLinkTarget | null {
  const safe = safeIncomingPath(path);
  const [pathname = '', search = ''] = safe.split(/(?=\?)/);
  const parsed = parsePropertyLink(pathname, search);
  return parsed || null;
}

/**
 * Sanitizes incoming deep link URLs or relative paths against an allowlist of approved routes.
 * Drops malicious schemes, credentials, query parameters, fragments, unauthorized hosts, or unauthorized routes.
 * Rejects /showcase in production and preview environments. Property links (T-27M) keep only a
 * validated slug and an optional valid `institution_id`; anything else returns the safe home.
 * Supports allowlisted HTTPS domains (dormiostay.com, *.dormiostay.com) and custom schemes.
 */
export function safeIncomingPath(
  path: string,
  isDev: boolean = __DEV__ && isDevelopment(),
): string {
  try {
    // Checked before `new URL`, which drops some control characters. \p{Cc} is all of them.
    if (/[\s#\\\p{Cc}]/u.test(path) || hasUnsafeRawPath(path)) return '/';
    if (path.startsWith('/') && !path.startsWith('//')) {
      const queryAt = path.indexOf('?');
      const pathname = queryAt < 0 ? path : path.slice(0, queryAt);
      const search = queryAt < 0 ? '' : path.slice(queryAt);
      const property = parsePropertyLink(pathname, search);
      if (property !== null) return property ? propertyRoute(property) : '/';
      if (pathname === '/search') return sanitizeSearchRoute(search);
      if (search || /%/.test(path)) return '/';
      return isAllowedRoute(pathname, isDev) ? pathname : '/';
    }
    // An absolute link may not hold a dot segment in its query either.
    if (path.split('/').some((part) => part === '.' || part === '..')) return '/';
    if (!/^[a-z-]+:\/\//i.test(path)) return '/';
    const url = new URL(path);
    if (url.port || url.username || url.password || url.hash) {
      return '/';
    }

    let route: string;
    if (url.protocol === 'https:') {
      if (!ALLOWED_HTTPS_HOSTS.has(url.hostname)) {
        return '/';
      }
      route = url.pathname.replace(/\/+$/, '') || '/';
    } else if (
      ['dormiostay:', 'dormiostay-development:', 'dormiostay-preview:'].includes(url.protocol)
    ) {
      route = '/' + [url.hostname, ...url.pathname.split('/')].filter(Boolean).join('/');
    } else {
      return '/';
    }
    if (exactRoutes.has(route) && !isExactLink(path, url, route)) return '/';
    const property = parsePropertyLink(route, url.search);
    if (property !== null) return property ? propertyRoute(property) : '/';
    if (route === '/search') return sanitizeSearchRoute(url.search);
    if (url.search) return '/';
    return isAllowedRoute(route, isDev) ? route : '/';
  } catch {
    return '/';
  }
}

export interface AuthActionLinkTarget {
  route: '/auth/verify-email' | '/auth/reset-password';
  token: string;
}

/**
 * Extracts a single-use email-verification or password-reset action token from
 * an allowlisted HTTPS or DormioStay custom-scheme link. Rejects untrusted
 * origins, embedded credentials, dot segments, control characters, and non-action routes.
 */
export function extractAuthActionLink(rawUrl: string): AuthActionLinkTarget | null {
  try {
    // Checked before `new URL`, which resolves dot segments and drops some control characters.
    if (/[\s%\\\p{Cc}]/u.test(rawUrl) || hasUnsafeRawPath(rawUrl)) return null;
    if (!/^[a-z-]+:\/\//i.test(rawUrl)) return null;
    const url = new URL(rawUrl);
    if (url.port || url.username || url.password) {
      return null;
    }
    let normalizedPath = '';
    if (url.protocol === 'https:') {
      if (!ALLOWED_HTTPS_HOSTS.has(url.hostname)) {
        return null;
      }
      normalizedPath = url.pathname.replace(/\/+$/, '') || '/';
    } else if (
      ['dormiostay:', 'dormiostay-development:', 'dormiostay-preview:'].includes(url.protocol)
    ) {
      normalizedPath = '/' + [url.hostname, ...url.pathname.split('/')].filter(Boolean).join('/');
    } else {
      return null;
    }

    let targetRoute: '/auth/verify-email' | '/auth/reset-password' | null = null;
    if (normalizedPath === '/verify-email' || normalizedPath === '/auth/verify-email') {
      targetRoute = '/auth/verify-email';
    } else if (normalizedPath === '/reset-password' || normalizedPath === '/auth/reset-password') {
      targetRoute = '/auth/reset-password';
    }
    if (!targetRoute) {
      return null;
    }

    if (url.search && url.hash) return null;
    const match = /^[?#]token=([A-Za-z0-9_-]{16,255})$/.exec(url.hash || url.search);
    return match?.[1] ? { route: targetRoute, token: match[1] } : null;
  } catch {
    return null;
  }
}
