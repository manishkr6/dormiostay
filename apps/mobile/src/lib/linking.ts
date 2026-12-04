import { isDevelopment } from './config';

const baseRoutes = new Set([
  '/',
  '/property-preview',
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

/**
 * Sanitizes incoming deep link URLs or relative paths against an allowlist of approved routes.
 * Drops malicious schemes, credentials, query parameters, fragments, unauthorized hosts, or unauthorized routes.
 * Rejects /showcase in production and preview environments.
 * Supports allowlisted HTTPS domains (dormiostay.com, *.dormiostay.com) and custom schemes.
 */
export function safeIncomingPath(path: string, isDev: boolean = isDevelopment()): string {
  try {
    if (/[\\%\s]/.test(path) || path.split('/').some((part) => part === '.' || part === '..'))
      return '/';
    if (path.startsWith('/') && !path.startsWith('//')) {
      return isAllowedRoute(path, isDev) ? path : '/';
    }
    if (!/^[a-z-]+:\/\//i.test(path)) return '/';
    const url = new URL(path);
    if (url.port || url.username || url.password || url.search || url.hash) {
      return '/';
    }

    if (url.protocol === 'https:') {
      if (!ALLOWED_HTTPS_HOSTS.has(url.hostname)) {
        return '/';
      }
      const route = url.pathname.replace(/\/+$/, '') || '/';
      return isAllowedRoute(route, isDev) ? route : '/';
    }

    if (!['dormiostay:', 'dormiostay-development:', 'dormiostay-preview:'].includes(url.protocol)) {
      return '/';
    }
    const route = '/' + [url.hostname, ...url.pathname.split('/')].filter(Boolean).join('/');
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
