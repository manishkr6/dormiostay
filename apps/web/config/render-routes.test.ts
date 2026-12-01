import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { renderRoutes } from './render-routes';

interface RenderBlueprintService {
  type?: unknown;
  name?: unknown;
  runtime?: unknown;
  envVars?: Array<Record<string, unknown>>;
}

function validateBlueprintFrontendOrigin(yamlContent: string): void {
  const parsed = parseYaml(yamlContent, { uniqueKeys: true }) as {
    services?: RenderBlueprintService[];
  } | null;
  const services = parsed?.services;
  if (!Array.isArray(services)) {
    throw new Error('Blueprint must define a services list');
  }

  const apiServices = services.filter((svc) => svc.name === 'dormiostay-api');
  const apiService = apiServices[0];
  if (apiServices.length !== 1 || !apiService) {
    throw new Error(`Expected exactly 1 dormiostay-api service, found ${apiServices.length}`);
  }

  const webServices = services.filter((svc) => svc.name === 'dormiostay-web');
  const webService = webServices[0];
  if (webServices.length !== 1 || !webService) {
    throw new Error(`Expected exactly 1 dormiostay-web service, found ${webServices.length}`);
  }
  if (webService.type !== 'web' || webService.runtime !== 'static') {
    throw new Error('Referenced dormiostay-web service must have type: web and runtime: static');
  }

  const envVars = apiService.envVars;
  if (!Array.isArray(envVars)) {
    throw new Error('dormiostay-api must define envVars');
  }

  const originEntries = envVars.filter((entry) => entry.key === 'FRONTEND_ORIGIN');
  const originEntry = originEntries[0];
  if (originEntries.length !== 1 || !originEntry) {
    throw new Error(
      `Expected exactly 1 FRONTEND_ORIGIN entry on dormiostay-api, found ${originEntries.length}`,
    );
  }

  if ('value' in originEntry || 'sync' in originEntry) {
    throw new Error('FRONTEND_ORIGIN must not define literal value or sync alongside fromService');
  }

  const expectedKeys = ['key', 'fromService'];
  const actualKeys = Object.keys(originEntry).sort();
  if (JSON.stringify(actualKeys) !== JSON.stringify([...expectedKeys].sort())) {
    throw new Error(`Unexpected keys in FRONTEND_ORIGIN entry: ${actualKeys.join(', ')}`);
  }

  const fromService = originEntry.fromService as Record<string, unknown> | undefined;
  if (!fromService || typeof fromService !== 'object' || Array.isArray(fromService)) {
    throw new Error('FRONTEND_ORIGIN must define a fromService mapping');
  }

  const fromKeys = Object.keys(fromService).sort();
  if (JSON.stringify(fromKeys) !== JSON.stringify(['envVarKey', 'name', 'type'])) {
    throw new Error(`Unexpected fromService keys: ${fromKeys.join(', ')}`);
  }

  if (
    fromService.type !== 'web' ||
    fromService.name !== 'dormiostay-web' ||
    fromService.envVarKey !== 'RENDER_EXTERNAL_URL'
  ) {
    throw new Error('FRONTEND_ORIGIN fromService must target dormiostay-web RENDER_EXTERNAL_URL');
  }
}

it.each(['https://staging-api.example.invalid', 'https://production-api.example.invalid'])(
  'keeps API rewrite before SPA fallback for %s',
  (origin) => {
    expect(renderRoutes(origin)).toEqual([
      { type: 'rewrite', source: '/api/*', destination: `${origin}/api/*` },
      { type: 'rewrite', source: '/*', destination: '/index.html' },
    ]);
  },
);

it.each([
  'http://example.invalid',
  'https://user:password@example.invalid',
  'https://example.invalid/api',
  'https://example.invalid?secret=x',
])('rejects invalid backend origin %s', (origin) => {
  expect(() => renderRoutes(origin)).toThrow();
});

describe('Render Blueprint Configuration (render.yaml)', () => {
  const rootPath = path.resolve(__dirname, '../../../render.yaml');
  const content = fs.readFileSync(rootPath, 'utf8');

  it('defines the web static site with branch, publish path and build command', () => {
    expect(content).toContain('name: dormiostay-web');
    expect(content).toContain('runtime: static');
    expect(content).toContain('branch: main');
    expect(content).toContain('buildCommand: npm ci && npm run build');
    expect(content).toContain('staticPublishPath: ./apps/web/dist');
  });

  it('preserves the SPA fallback route while keeping unverified API proxy rewrite disabled', () => {
    // SPA catch-all fallback must be actively configured
    expect(content).toMatch(/source:\s*\/\*\s*\n\s*destination:\s*\/index\.html/);

    // Active (uncommented) /api/* proxy rewrite must NOT be present until verified
    expect(content).not.toMatch(/^(\s*)-\s+type:\s*rewrite\s*\n\s+source:\s*\/api\/\*/m);

    // Explicit verification instructions must be present in comments
    expect(content).toContain(
      'SECURITY NOTICE: Disabled until the staging API service is provisioned',
    );
    expect(content).toContain('DO NOT activate with unverified placeholders');
  });

  it('defines the FastAPI web service with plan: free, branch: main, and APP_ENV: staging', () => {
    expect(content).toContain('name: dormiostay-api');
    expect(content).toContain('plan: free');
    expect(content).toContain('branch: main');
    expect(content).toContain('runtime: python');
    expect(content).toContain('rootDir: apps/api');
    expect(content).toContain('healthCheckPath: /healthz');
    expect(content).toContain('uvicorn app.main:app --host 0.0.0.0 --port $PORT');
    expect(content).toMatch(/key: AUTH_ENDPOINTS_ENABLED\s+value: 'false'/);
    expect(content).not.toMatch(/^\s*- key: (DATABASE_URL_DIRECT|NEON_API_KEY)\s*$/m);
    expect(content).toMatch(/key: APP_ENV\s+value: staging/);
    expect(content).toMatch(/key: DATABASE_URL\s+sync: false/);
    validateBlueprintFrontendOrigin(content);
    expect(content).toMatch(/key: SENTRY_DSN\s+sync: false/);
  });

  it('accepts valid inline YAML comments and rejects malformed FRONTEND_ORIGIN configurations', () => {
    const validBlueprint = [
      'services: # top-level services list',
      '  - type: web',
      '    name: dormiostay-web # static site',
      '    runtime: static',
      '  - type: web',
      '    name: dormiostay-api # FastAPI service',
      '    runtime: python',
      '    envVars:',
      '      - key: FRONTEND_ORIGIN',
      '        fromService: # cross-service reference',
      '          type: web',
      '          name: dormiostay-web',
      '          envVarKey: RENDER_EXTERNAL_URL # exact URL',
    ].join('\n');
    expect(() => validateBlueprintFrontendOrigin(validBlueprint)).not.toThrow();

    const invalidCases: Array<[string, string]> = [
      [
        'incorrect top-level services section (mapping instead of sequence)',
        'services:\n  dormiostay-api:\n    runtime: python\n',
      ],
      [
        'duplicate YAML mapping keys in fromService',
        validBlueprint.replace(
          '          envVarKey: RENDER_EXTERNAL_URL # exact URL',
          '          envVarKey: RENDER_EXTERNAL_URL\n          envVarKey: RENDER_EXTERNAL_URL',
        ),
      ],
      [
        'binding placed on wrong service while dormiostay-api lacks it',
        validBlueprint
          .replace(
            '    runtime: static',
            [
              '    runtime: static',
              '    envVars:',
              '      - key: FRONTEND_ORIGIN',
              '        fromService:',
              '          type: web',
              '          name: dormiostay-web',
              '          envVarKey: RENDER_EXTERNAL_URL',
            ].join('\n'),
          )
          .replace(
            [
              '      - key: FRONTEND_ORIGIN',
              '        fromService: # cross-service reference',
              '          type: web',
              '          name: dormiostay-web',
              '          envVarKey: RENDER_EXTERNAL_URL # exact URL',
            ].join('\n'),
            '      - key: APP_ENV\n        value: staging',
          ),
      ],
      [
        'missing FRONTEND_ORIGIN on dormiostay-api',
        validBlueprint.replace(
          [
            '      - key: FRONTEND_ORIGIN',
            '        fromService: # cross-service reference',
            '          type: web',
            '          name: dormiostay-web',
            '          envVarKey: RENDER_EXTERNAL_URL # exact URL',
          ].join('\n'),
          '      - key: APP_ENV\n        value: staging',
        ),
      ],
      [
        'duplicate FRONTEND_ORIGIN entries on dormiostay-api',
        `${validBlueprint}\n      - key: FRONTEND_ORIGIN\n        sync: false`,
      ],
      [
        'conflicting sync: false alongside fromService',
        validBlueprint.replace(
          '        fromService: # cross-service reference',
          '        sync: false\n        fromService:',
        ),
      ],
      [
        'conflicting literal value alongside fromService',
        validBlueprint.replace(
          '        fromService: # cross-service reference',
          '        value: https://example.com\n        fromService:',
        ),
      ],
      [
        'suffixed or incorrect envVarKey',
        validBlueprint.replace('RENDER_EXTERNAL_URL # exact URL', 'RENDER_EXTERNAL_URL_EXTRA'),
      ],
      [
        'incorrect source service name',
        validBlueprint.replace(
          '          name: dormiostay-web\n          envVarKey:',
          '          name: dormiostay-web-staging\n          envVarKey:',
        ),
      ],
      [
        'incorrect source service runtime (not static)',
        validBlueprint.replace('    runtime: static', '    runtime: python'),
      ],
      [
        'duplicate dormiostay-api service',
        `${validBlueprint}\n  - type: web\n    name: dormiostay-api\n    runtime: python`,
      ],
    ];

    for (const [label, blueprint] of invalidCases) {
      expect(() => validateBlueprintFrontendOrigin(blueprint), label).toThrow();
    }
  });

  it('keeps worker cron unprovisioned until T-09 delivery', () => {
    // Cron worker should not be an active (uncommented) service
    expect(content).not.toMatch(/^-\s+type:\s*cron/m);
  });
});
