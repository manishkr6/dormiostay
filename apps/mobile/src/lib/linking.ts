import { isValidPropertySlug, normalizeInstitutionId } from '../../../property-detail';
import { isDevelopment } from './config';

const baseRoutes = new Set([
  '/',
  '/help',
  '/auth/login',
  '/auth/signup',
  '/auth/verify-email',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/tenant',
  '/tenant/saved',
  '/tenant/visits',
  '/tenant/notifications',
  '/tenant/profile',
  '/owner',
  '/owner/properties',
  '/owner/visits',
  '/owner/availability',
  '/owner/account',
]);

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
export function isAllowedRoute(route: string, isDev: boolean = isDevelopment()): boolean {
  if (route === '/showcase') {
    return isDev;
  }
  return baseRoutes.has(route);
}

export interface PropertyLinkTarget {
  slug: string;
  institutionId: string | null;
}

/** The app's internal property route (legacy `/properties/:slug` file route, T-25M callers). */
export function propertyRoute(target: PropertyLinkTarget): string {
  return target.institutionId
    ? `/properties/${target.slug}?institution_id=${target.institutionId}`
    : `/properties/${target.slug}`;
}

const PROPERTY_PATH_RE = /^\/propert(?:y|ies)\/([^/]+)$/;

/**
 * A property path and query, or null when the path is not a property route. Canonical
 * `/property/:slug` and legacy `/properties/:slug` are accepted with a strictly valid slug and at
 * most one well-formed `institution_id`. Any other or repeated parameter (including `preview`)
 * makes the link invalid (`false`): links navigate and never carry authorization.
 */
function parsePropertyLink(pathname: string, search: string): PropertyLinkTarget | false | null {
  const match = PROPERTY_PATH_RE.exec(pathname);
  if (!match)
    return pathname.startsWith('/property/') || pathname.startsWith('/properties/') ? false : null;
  const slug = match[1] ?? '';
  if (!isValidPropertySlug(slug)) return false;
  const query = search.startsWith('?') ? search.slice(1) : search;
  if (query === '') return { slug, institutionId: null };
  const pair = /^institution_id=([^&=]+)$/.exec(query);
  const institutionId = pair ? normalizeInstitutionId(pair[1]) : null;
  if (!institutionId || pair?.[1] !== institutionId) return false;
  return { slug, institutionId };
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
export function safeIncomingPath(path: string, isDev: boolean = isDevelopment()): string {
  try {
    if (/[\\%\s#]/.test(path) || path.split('/').some((part) => part === '.' || part === '..'))
      return '/';
    if (path.startsWith('/') && !path.startsWith('//')) {
      const queryAt = path.indexOf('?');
      const pathname = queryAt < 0 ? path : path.slice(0, queryAt);
      const property = parsePropertyLink(pathname, queryAt < 0 ? '' : path.slice(queryAt));
      if (property !== null) return property ? propertyRoute(property) : '/';
      return isAllowedRoute(path, isDev) ? path : '/';
    }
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
    const property = parsePropertyLink(route, url.search);
    if (property !== null) return property ? propertyRoute(property) : '/';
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
 * origins, embedded credentials, and non-action routes.
 */
export function extractAuthActionLink(rawUrl: string): AuthActionLinkTarget | null {
  try {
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

    if (/[\\%\s]/.test(rawUrl) || rawUrl.split('/').some((part) => part === '.' || part === '..'))
      return null;
    if (url.search && url.hash) return null;
    const match = /^[?#]token=([A-Za-z0-9_-]{16,255})$/.exec(url.hash || url.search);
    return match?.[1] ? { route: targetRoute, token: match[1] } : null;
  } catch {
    return null;
  }
}
