import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse as parseYaml } from 'yaml';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

interface Header {
  path: string;
  name: string;
  value: string;
}
const services = (
  parseYaml(read('render.yaml'), { uniqueKeys: true }) as {
    services: { name: string; headers?: Header[] }[];
  }
).services;
const headers = services.find((service) => service.name === 'dormiostay-web')?.headers ?? [];

/** Returns the directives of a policy that is set exactly once, for every path. */
function policy(name: string): Record<string, string[]> {
  const found = headers.filter((header) => header.name === name);
  expect(found.map((header) => header.path)).toEqual(['/*']);
  const parts = found[0]!.value.split(';').map((part) => part.trim().split(/\s+/));
  const directives = Object.fromEntries(parts.map(([key, ...values]) => [key, values]));
  expect(Object.keys(directives)).toHaveLength(parts.length); // a repeated directive is ignored
  return directives;
}

const ENFORCED = {
  'frame-ancestors': ["'none'"],
  'base-uri': ["'self'"],
  'object-src': ["'none'"],
  'form-action': ["'self'"],
};

describe('Web Content Security Policy (T-46)', () => {
  it('enforces only the directives that cannot block a page asset', () => {
    expect(policy('Content-Security-Policy')).toEqual(ENFORCED);
  });

  it('reports the full policy, with the exact origins that the app uses', () => {
    expect(policy('Content-Security-Policy-Report-Only')).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': [
        "'self'",
        'data:',
        'blob:',
        'https://res.cloudinary.com',
        'https://maps.geoapify.com',
        // The Admin preview of a private verification image, through its short-lived link.
        'https://*.r2.cloudflarestorage.com',
      ],
      'connect-src': [
        "'self'",
        'https://maps.geoapify.com',
        'https://api.cloudinary.com',
        'https://*.r2.cloudflarestorage.com',
      ],
      'worker-src': ["'self'", 'blob:'],
      ...ENFORCED,
    });
  });

  it('blocks no private storage host, whichever provider the API signs links for', () => {
    // Backblaze B2 (R2_ENDPOINT_HOST) is not in the report-only policy, so it is only reported.
    // Add its exact host to img-src and connect-src before the full policy is enforced.
    const enforced = Object.keys(policy('Content-Security-Policy'));
    for (const directive of ['default-src', 'img-src', 'connect-src'])
      expect(enforced).not.toContain(directive);
  });

  it('keeps the other security headers', () => {
    expect(headers.map((header) => header.name)).toEqual([
      'X-Frame-Options',
      'X-Content-Type-Options',
      'Referrer-Policy',
      'Permissions-Policy',
      'Content-Security-Policy',
      'Content-Security-Policy-Report-Only',
    ]);
    // "Use current location" on the host application needs the position. Nothing needs the rest.
    expect(headers.find((header) => header.name === 'Permissions-Policy')?.value).toBe(
      'camera=(), microphone=(), geolocation=(self), payment=()',
    );
  });

  it('has no inline script or event handler in index.html', () => {
    const page = new DOMParser().parseFromString(read('apps/web/index.html'), 'text/html');
    const handlers = [...page.querySelectorAll('*')].flatMap((element) =>
      element.getAttributeNames().filter((name) => name.startsWith('on')),
    );
    expect(handlers).toEqual([]);
    const scripts = [...page.querySelectorAll('script')];
    expect(scripts.map((script) => script.getAttribute('src'))).toEqual([
      '/hero-preload.js',
      '/font-loader.js',
      '/src/main.tsx',
    ]);
    expect(scripts.map((script) => script.textContent)).toEqual(['', '', '']);
  });
});

describe('font-loader.js', () => {
  const run = () => new Function(read('apps/web/public/font-loader.js'))();
  const link = () => document.querySelector<HTMLLinkElement>('link[data-font-stylesheet]')!;

  afterEach(() => {
    document.head.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('applies the fonts when the stylesheet loads', () => {
    document.head.innerHTML = '<link data-font-stylesheet media="print" />';
    run();
    expect(link().media).toBe('print');
    link().dispatchEvent(new Event('load'));
    expect(link().media).toBe('all');
  });

  it('applies the fonts at once when the stylesheet loaded first', () => {
    document.head.innerHTML = '<link data-font-stylesheet media="print" />';
    vi.spyOn(link(), 'sheet', 'get').mockReturnValue({} as CSSStyleSheet);
    run();
    expect(link().media).toBe('all');
  });

  it('does nothing without the link', () => {
    expect(run).not.toThrow();
  });
});

describe('hero-preload.js', () => {
  const run = () => new Function(read('apps/web/public/hero-preload.js'))();
  const preloads = () => [
    ...document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]'),
  ];

  afterEach(() => {
    document.head.innerHTML = '';
    window.history.replaceState(null, '', '/');
  });

  it('preloads the photos that the homepage shows, one for each screen size', () => {
    run();
    expect(preloads().map((link) => [link.getAttribute('href'), link.media])).toEqual([
      ['/assets/hero-bg-mobile.webp', '(max-width: 639px)'],
      ['/assets/hero-bg.webp', '(min-width: 640px)'],
    ]);
    const hero = read('apps/web/src/components/home/DiscoveryHero.tsx');
    for (const link of preloads()) expect(hero).toContain(link.getAttribute('href'));
  });

  it.each(['/about', '/for-owners', '/search', '/terms'])('downloads nothing on %s', (path) => {
    window.history.replaceState(null, '', path);
    run();
    expect(preloads()).toEqual([]);
  });
});
