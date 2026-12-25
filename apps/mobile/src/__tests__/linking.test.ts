import { mapNotificationLinkForRole } from '../lib/notifications-api';
import { extractAuthActionLink, isAllowedRoute, safeIncomingPath } from '../lib/linking';

describe('Deep Linking and Safe Path Redirection', () => {
  it('allows approved public routes', () => {
    expect(safeIncomingPath('/')).toBe('/');
    // T-27M retired the mock preview route; it is no longer a deep-link destination.
    expect(safeIncomingPath('/property-preview')).toBe('/');
    expect(safeIncomingPath('/help')).toBe('/help');
  });

  it('allows approved auth shell routes', () => {
    expect(safeIncomingPath('/auth/login')).toBe('/auth/login');
    expect(safeIncomingPath('/auth/signup')).toBe('/auth/signup');
  });

  it('allows approved tenant shell routes', () => {
    expect(safeIncomingPath('/tenant')).toBe('/tenant');
    expect(safeIncomingPath('/tenant/saved')).toBe('/tenant/saved');
    expect(safeIncomingPath('/tenant/visits')).toBe('/tenant/visits');
    expect(safeIncomingPath('/tenant/notifications')).toBe('/tenant/notifications');
    expect(safeIncomingPath('/tenant/reports')).toBe('/tenant/reports');
    expect(safeIncomingPath('/tenant/profile')).toBe('/tenant/profile');
    expect(safeIncomingPath('/tenant/explore')).toBe('/tenant/explore');
    // Only the app itself may open the keyboard on Explore.
    expect(safeIncomingPath('/search?location_query=Tadong&focus=1')).toBe(
      '/search?location_query=Tadong',
    );
  });

  it('allows approved owner shell routes', () => {
    expect(safeIncomingPath('/owner')).toBe('/owner');
    expect(safeIncomingPath('/owner/properties')).toBe('/owner/properties');
    expect(safeIncomingPath('/owner/visits')).toBe('/owner/visits');
    expect(safeIncomingPath('/owner/availability')).toBe('/owner/availability');
    expect(safeIncomingPath('/owner/account')).toBe('/owner/account');
    expect(safeIncomingPath('/owner/reports')).toBe('/owner/reports');
  });

  it('allows custom scheme deep links matching valid routes', () => {
    expect(safeIncomingPath('dormiostay://property-preview')).toBe('/');
    expect(safeIncomingPath('dormiostay-development://help')).toBe('/help');
    expect(safeIncomingPath('dormiostay-preview://tenant')).toBe('/tenant');
  });

  it('allows allowlisted HTTPS deep links matching valid routes', () => {
    expect(safeIncomingPath('https://dormiostay.com/help')).toBe('/help');
    expect(safeIncomingPath('https://dormiostay.com/property-preview')).toBe('/');
    expect(safeIncomingPath('https://preview.dormiostay.com/tenant')).toBe('/tenant');
    expect(safeIncomingPath('https://staging.dormiostay.com/auth/login')).toBe('/auth/login');
  });

  it('safely falls back to root / for unknown or unapproved routes', () => {
    expect(safeIncomingPath('/admin')).toBe('/');
    expect(safeIncomingPath('/admin/moderation')).toBe('/');
    expect(safeIncomingPath('/unknown-path')).toBe('/');
    expect(safeIncomingPath('//evil.com')).toBe('/');
    expect(safeIncomingPath('https://dormiostay.com/admin')).toBe('/');
    expect(safeIncomingPath('https://dormiostay.com/admin/moderation')).toBe('/');
    expect(safeIncomingPath('https://dormiostay.com/unknown-route')).toBe('/');
  });

  it('safely falls back to root / for unauthorized hosts, schemes, credentials, or query injections', () => {
    expect(safeIncomingPath('https://evil.com/phishing')).toBe('/');
    expect(safeIncomingPath('https://evil.com/help')).toBe('/');
    expect(safeIncomingPath('https://not-dormiostay.com/help')).toBe('/');
    expect(safeIncomingPath('javascript:alert(1)')).toBe('/');
    expect(safeIncomingPath('dormiostay://user:pass@tenant')).toBe('/');
    expect(safeIncomingPath('dormiostay://tenant?arbitrary=1')).toBe('/');
    expect(safeIncomingPath('dormiostay://tenant#hash')).toBe('/');
    expect(safeIncomingPath('https://user:pass@dormiostay.com/help')).toBe('/');
    expect(safeIncomingPath('https://dormiostay.com/help?token=secret')).toBe('/');
    expect(safeIncomingPath('https://dormiostay.com/help#section')).toBe('/');
  });
});

describe('Report links are accepted only in their exact form (T-32M)', () => {
  const FORMS = [
    ['relative', '/'],
    ['HTTPS', 'https://dormiostay.com/'],
    ['staging HTTPS', 'https://staging.dormiostay.com/'],
    ['custom scheme', 'dormiostay://'],
    ['preview scheme', 'dormiostay-preview://'],
  ] as const;
  const CASES = (['tenant', 'owner'] as const).flatMap((role) =>
    FORMS.map(([form, prefix]) => [role, form, prefix] as const),
  );

  it.each(CASES)('accepts the exact %s path as a %s link', (role, _form, prefix) => {
    expect(safeIncomingPath(`${prefix}${role}/reports`)).toBe(`/${role}/reports`);
  });

  it.each(CASES)('rejects malformed %s paths as a %s link', (role, _form, prefix) => {
    for (const malformed of [
      `${role}/reports/`,
      `${role}/reports//`,
      `${role}//reports`,
      `/${role}/reports`,
      `${role}/reports?`,
      `${role}/reports?foo=1`,
      `${role}/reports/?`,
      `${role}/reports#`,
      `${role}/reports#x`,
      `${role}/reports?#`,
      `${role}/reports/123`,
      `${role}/reports/../saved`,
      `${role}/saved/../reports`,
      `${role}/./reports`,
      `${role}/%72eports`,
      `${role}/reports%2F`,
      `${role}%2Freports`,
      `${role}/reports%3F`,
      `${role}/reports\u0001`,
      `${role}\\reports`,
      `${role}/Reports`,
    ])
      expect([malformed, safeIncomingPath(prefix + malformed)]).toEqual([malformed, '/']);
  });

  it.each(CASES)('rejects dot segments under %s reports as a %s link', (role, _form, prefix) => {
    const dots = ['..', '.', '%2e%2e', '%2E%2E', '.%2e', '%2e', '..%2f', '..%2F', '..%5c', '..%5C'];
    for (const dot of [...dots, '..\\', '../visits', '%2e%2e/visits', 'x/../..'])
      for (const end of ['', '?', '#', '?a=1', '#x', '/', '/?']) {
        const link = `${prefix}${role}/reports/${dot}${end}`;
        expect([link, safeIncomingPath(link)]).toEqual([link, '/']);
        expect(mapNotificationLinkForRole(link, role)).toBeNull();
      }
  });

  it.each(CASES)('rejects control characters in %s report %ss', (role, _form, prefix) => {
    for (const control of ['\t', '\r', '\n', '\u0000', '\u0001', '\u001f', '\u007f'])
      for (const link of [
        `${control}${prefix}${role}/reports`,
        `${prefix}${role}${control}/reports`,
        `${prefix}${role}/rep${control}orts`,
        `${prefix}${role}/reports${control}`,
      ]) {
        expect([link, safeIncomingPath(link)]).toEqual([link, '/']);
        expect(mapNotificationLinkForRole(link, role)).toBeNull();
      }
  });

  it('applies the raw path check to other routes and keeps their valid queries', () => {
    for (const link of [
      'https://dormiostay.com/tenant/visits/..?',
      'dormiostay://owner/visits/..?',
      'dormiostay://../tenant/visits',
      'https://dormiostay.com/tenant/./visits',
      // `new URL` would drop these control characters.
      'https://dormiostay.com/tenant/visits\u0001',
      '\u0000dormiostay://owner/visits',
      'dormiostay://owner/visits\u001f',
    ])
      expect(safeIncomingPath(link)).toBe('/');
    const institution = '0d7f3a52-0f5e-4c1b-9a43-5a1c2d3e4f50';
    for (const prefix of ['/', 'https://dormiostay.com/', 'dormiostay://']) {
      expect(safeIncomingPath(`${prefix}property/green-stay?institution_id=${institution}`)).toBe(
        `/properties/green-stay?institution_id=${institution}`,
      );
      expect(safeIncomingPath(`${prefix}search?location_query=St.%20Mary`)).toBe(
        '/search?location_query=St.+Mary',
      );
      // Already refused before T-32M: these routes take no other parameters.
      expect(safeIncomingPath(`${prefix}properties/green-stay?source=share`)).toBe('/');
      expect(safeIncomingPath(`${prefix}auth/login?returnTo=%2Ftenant%2Freports`)).toBe('/');
    }
  });

  it('still refuses other hosts, ports and credentials, and treats the host as case-insensitive', () => {
    for (const link of [
      'https://evil.com/tenant/reports',
      'https://dormiostay.com:8443/tenant/reports',
      'https://user@dormiostay.com/tenant/reports',
      'https:///dormiostay.com/tenant/reports',
      'http://dormiostay.com/tenant/reports',
      'other://tenant/reports',
    ])
      expect(safeIncomingPath(link)).toBe('/');
    expect(safeIncomingPath('HTTPS://DormioStay.com/tenant/reports')).toBe('/tenant/reports');
  });

  it('leaves the clean-up of other routes unchanged', () => {
    expect(safeIncomingPath('https://dormiostay.com/tenant/visits/')).toBe('/tenant/visits');
    expect(safeIncomingPath('dormiostay://owner/visits/')).toBe('/owner/visits');
  });
});

describe('Component Showcase Route Guarding', () => {
  it('allows /showcase in development mode', () => {
    expect(isAllowedRoute('/showcase', true)).toBe(true);
    expect(safeIncomingPath('/showcase', true)).toBe('/showcase');
    expect(safeIncomingPath('dormiostay-development://showcase', true)).toBe('/showcase');
    expect(safeIncomingPath('https://dormiostay.com/showcase', true)).toBe('/showcase');
  });

  it('rejects /showcase by default in a release bundle, whatever its variant', () => {
    const variant = process.env.EXPO_PUBLIC_APP_VARIANT;
    const runtime = globalThis as unknown as { __DEV__: boolean };
    process.env.EXPO_PUBLIC_APP_VARIANT = 'development';
    try {
      expect(safeIncomingPath('/showcase')).toBe('/showcase');
      runtime.__DEV__ = false;
      expect(isAllowedRoute('/showcase')).toBe(false);
      expect(safeIncomingPath('dormiostay-development://showcase')).toBe('/');
    } finally {
      runtime.__DEV__ = true;
      if (variant === undefined) delete process.env.EXPO_PUBLIC_APP_VARIANT;
      else process.env.EXPO_PUBLIC_APP_VARIANT = variant;
    }
  });

  it('rejects /showcase in production and preview modes', () => {
    expect(isAllowedRoute('/showcase', false)).toBe(false);
    expect(safeIncomingPath('/showcase', false)).toBe('/');
    expect(safeIncomingPath('dormiostay://showcase', false)).toBe('/');
    expect(safeIncomingPath('dormiostay-development://showcase', false)).toBe('/');
    expect(safeIncomingPath('https://dormiostay.com/showcase', false)).toBe('/');
  });
});

describe('Malformed Percent-Encoding Mitigation', () => {
  it('safely rejects malformed percent-encoded URLs and repeated % runs before routing', () => {
    const repeatedPercent = '%'.repeat(500);
    expect(safeIncomingPath(`https://dormiostay.com/help?x=${repeatedPercent}`)).toBe('/');
    expect(safeIncomingPath(`dormiostay://verify-email?token=%E0%A4%A`)).toBe('/');
    expect(
      extractAuthActionLink(`https://dormiostay.com/verify-email?token=%E0%A4%A${repeatedPercent}`),
    ).toBeNull();
    expect(
      extractAuthActionLink(`https://dormiostay.com/reset-password#token=%E0%A4%A`),
    ).toBeNull();
  });
});

describe('Auth action links are read as written (T-44M, D8)', () => {
  const TOKEN = 'verify_secret_token_123456';
  const bases = [
    'https://dormiostay.com/',
    'https://staging.dormiostay.com/auth/',
    'dormiostay://',
    'dormiostay-preview://auth/',
  ];

  it.each(bases)('accepts plain links under %s', (base) => {
    for (const action of ['verify-email', 'reset-password'] as const)
      for (const mark of ['?', '#', '/?', '/#'])
        expect(extractAuthActionLink(`${base}${action}${mark}token=${TOKEN}`)).toEqual({
          route: `/auth/${action}`,
          token: TOKEN,
        });
  });

  it.each(bases)('rejects dot segments under %s', (base) => {
    for (const path of [
      'verify-email/x/..',
      'verify-email/x/../',
      'verify-email/.',
      'verify-email/./',
      'x/../verify-email',
      './verify-email',
      'verify-email/x/%2e%2e',
      'verify-email\\x\\..',
    ])
      for (const mark of ['?', '#'])
        expect(extractAuthActionLink(`${base}${path}${mark}token=${TOKEN}`)).toBeNull();
  });

  it.each(bases)('rejects control characters and spaces anywhere under %s', (base) => {
    const link = `${base}verify-email?token=${TOKEN}`;
    for (const character of [
      '\u0000',
      '\u0001',
      '\t',
      '\n',
      '\r',
      '\u001f',
      '\u007f',
      '\u0085',
      ' ',
    ])
      for (const at of [0, base.length, base.length + 6, link.length - 4, link.length])
        expect(extractAuthActionLink(link.slice(0, at) + character + link.slice(at))).toBeNull();
  });
});
