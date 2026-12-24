// The two local servers of the T-45 browser tests. Run with `node`, both on 127.0.0.1 only:
//  - the Web server: the production build of scripts/e2e/build-web.sh, with the exact headers and
//    rewrites of render.yaml;
//  - the support server: captured email, and stand-ins for storage, photo, address, map and font
//    providers. The API and the browser use the same stand-ins, so an upload has to be complete
//    and correct for the API to accept it afterwards.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { png } from './png.ts';

const HOST = '127.0.0.1';
const WEB_PORT = 4173;
const SUPPORT_PORT = 4174;
const API_PORT = 8010;
const MAP_KEY = 'synthetic-e2e-map-key';

const web = path.resolve(import.meta.dirname, '../..');
const dist = path.join(web, 'node_modules/.cache/e2e-dist'); // never the normal apps/web/dist

function fail(reason: string): never {
  console.error(`E2E_SERVER_REJECTED: ${reason}`);
  process.exit(1);
}

// ------------------------------------------------------------------------------- Web server

const EXPECTED_HEADERS = [
  'Content-Security-Policy',
  'Content-Security-Policy-Report-Only',
  'Permissions-Policy',
  'Referrer-Policy',
  'X-Content-Type-Options',
  'X-Frame-Options',
];

function deployedHeaders(): Record<string, string> {
  const blueprint = parseYaml(readFileSync(path.join(web, '../../render.yaml'), 'utf8')) as {
    services: { name: string; headers?: { path: string; name: string; value: string }[] }[];
  };
  const headers = blueprint.services.find((s) => s.name === 'dormiostay-web')?.headers ?? [];
  const names = headers.map((header) => header.name).sort();
  if (
    headers.some((header) => header.path !== '/*') ||
    JSON.stringify(names) !== JSON.stringify(EXPECTED_HEADERS)
  )
    fail('render.yaml no longer sets exactly the six expected headers on /*');
  return Object.fromEntries(headers.map((header) => [header.name, header.value]));
}

/** A build made with a developer's own map key would send that key to the browser tests. */
function assertSyntheticBuild() {
  const assets = path.join(dist, 'assets');
  if (!existsSync(assets)) fail('The browser-test build is missing; run scripts/e2e/build-web.sh');
  const scripts = readdirSync(assets).filter((name) => name.endsWith('.js'));
  if (!scripts.some((name) => readFileSync(path.join(assets, name), 'utf8').includes(MAP_KEY)))
    fail('The build does not hold the synthetic map key; run scripts/e2e/build-web.sh');
}

const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

function proxyToApi(req: IncomingMessage, res: ServerResponse) {
  const upstream = httpRequest(
    { host: HOST, port: API_PORT, method: req.method, path: req.url, headers: req.headers },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.rawHeaders);
      answer.pipe(res);
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(upstream);
}

function serveWeb(headers: Record<string, string>) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const { pathname } = new URL(req.url ?? '/', 'http://local');
    if (pathname.startsWith('/api/')) return proxyToApi(req, res);
    let file = path.join(dist, path.normalize(decodeURIComponent(pathname)));
    // Every unknown path is rewritten to the application, as on the hosted site.
    if (!file.startsWith(dist + path.sep) || !path.extname(file) || !existsSync(file))
      file = path.join(dist, 'index.html');
    res.writeHead(200, {
      ...headers,
      'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    });
    res.end(readFileSync(file));
  };
}

// --------------------------------------------------------------------------- support server

interface Mail {
  to: string;
  subject: string;
  text: string;
}
interface Photo {
  public_id: string;
  bytes: number;
  width: number;
  height: number;
}
const mailbox: Mail[] = [];
const documents = new Map<string, { type: string; body: Buffer }>();
const photos = new Map<string, Photo>();

const PHOTO = png(1200, 900, [109, 74, 255]);
const TILE = png(256, 256, [232, 236, 230]);
const PIXEL = png(1, 1, [255, 255, 255]);
// Any real font file. The stylesheet below uses it only for the rupee sign, so the page downloads it
// while its letters keep the normal widths of the fallback fonts.
const FONT = readFileSync(
  path.resolve(
    web,
    '../../node_modules/@expo-google-fonts/material-symbols/200ExtraLight/MaterialSymbols_200ExtraLight.ttf',
  ),
);
const MAPS = 'https://maps.geoapify.com/v1';
// Uses each kind of request that a Geoapify style makes: tiles, sprites and glyphs.
const MAP_STYLE = {
  version: 8,
  sprite: `${MAPS}/sprites/osm-bright/sprite`,
  glyphs: `${MAPS}/fonts/{fontstack}/{range}.pbf`,
  sources: {
    base: {
      type: 'raster',
      tiles: [`${MAPS}/tile/osm-bright/{z}/{x}/{y}.png`],
      tileSize: 256,
      attribution: 'Synthetic map',
    },
    place: {
      type: 'geojson',
      data: {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [88.6, 27.32] },
        properties: { name: 'Tadong' },
      },
    },
  },
  layers: [
    { id: 'base', type: 'raster', source: 'base' },
    {
      id: 'place',
      type: 'symbol',
      source: 'place',
      layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'] },
    },
  ],
};

interface Answer {
  status?: number;
  type?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
}
const json = (value: unknown, status = 200): Answer => ({
  status,
  type: 'application/json',
  body: JSON.stringify(value),
});

function storage(req: IncomingMessage, key: string, body: Buffer): Answer {
  const type = req.headers['content-type'] ?? '';
  if (req.method === 'PUT') {
    // The signed link allows one create, of the declared type and size.
    if (req.headers['if-none-match'] !== '*' || !type || body.length === 0) return { status: 403 };
    if (documents.has(key)) return { status: 412 };
    documents.set(key, { type, body });
    return { status: 200 };
  }
  const found = documents.get(key);
  if (!found) return { status: 404 };
  const range = /^bytes=0-(\d+)$/.exec(req.headers.range ?? '');
  if (!range) return { status: 200, type: found.type, body: found.body };
  const part = found.body.subarray(0, Number(range[1]) + 1);
  return {
    status: 206,
    type: found.type,
    headers: { 'content-range': `bytes 0-${part.length - 1}/${found.body.length}` },
    body: part,
  };
}

async function photoService(req: IncomingMessage, pathname: string, body: Buffer): Promise<Answer> {
  const describe = (photo: Photo, cloud: string) => ({
    ...photo,
    resource_type: 'image',
    type: 'upload',
    format: 'png',
    secure_url: `https://res.cloudinary.com/${cloud}/image/upload/v1/${photo.public_id}.png`,
  });
  const [, cloud = '', action = ''] = /^\/v1_1\/([^/]+)\/(.+)$/.exec(pathname) ?? [];
  if (req.method === 'POST' && action === 'image/upload') {
    const form = await new Response(new Uint8Array(body), {
      headers: { 'content-type': req.headers['content-type'] ?? '' },
    }).formData();
    const file = form.get('file');
    if (!(file instanceof File) || !form.get('signature')) return json({ error: {} }, 401);
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.toString('latin1', 1, 4) !== 'PNG') return json({ error: {} }, 400);
    const photo = {
      public_id: `${String(form.get('folder'))}/${String(form.get('public_id'))}`,
      bytes: bytes.length,
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    };
    photos.set(photo.public_id, photo);
    return json(describe(photo, cloud));
  }
  if (req.method === 'POST' && action === 'image/destroy') return json({ result: 'ok' });
  const found = photos.get(decodeURIComponent(action.replace('resources/image/upload/', '')));
  return found ? json(describe(found, cloud)) : json({ error: {} }, 404);
}

const ADDRESS = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [88.5986, 27.3174] },
      properties: {
        formatted: 'House 45, 5th Mile, Tadong, Gangtok 737102',
        suburb: 'Tadong',
        city: 'Gangtok',
        country: 'India',
        place_id: 'synthetic-place',
      },
    },
  ],
};

function maps(pathname: string): Answer {
  if (pathname.endsWith('/style.json')) return json(MAP_STYLE);
  if (pathname.includes('/sprites/'))
    return pathname.endsWith('.json') ? json({}) : { type: 'image/png', body: PIXEL };
  if (pathname.includes('/fonts/')) return { type: 'application/x-protobuf', body: '' };
  return { type: 'image/png', body: TILE };
}

async function provider(
  req: IncomingMessage,
  host: string,
  url: URL,
  body: Buffer,
): Promise<Answer> {
  switch (host) {
    case 'dormiostay-e2e.r2.cloudflarestorage.com':
      return storage(req, url.pathname, body);
    case 'api.cloudinary.com':
      return photoService(req, url.pathname, body);
    case 'res.cloudinary.com':
      return { type: 'image/png', body: PHOTO };
    case 'api.geoapify.com':
      return json(ADDRESS);
    case 'maps.geoapify.com':
      return maps(url.pathname);
    case 'fonts.googleapis.com':
      return {
        type: 'text/css',
        body: ['Inter', 'Playfair Display']
          .map(
            (family) =>
              `@font-face{font-family:'${family}';font-weight:400 700;src:url(https://fonts.gstatic.com/s/e2e.ttf) format('truetype');unicode-range:U+20B9}`,
          )
          .join('\n'),
      };
    case 'fonts.gstatic.com':
      return { type: 'font/ttf', body: FONT };
    default:
      return { status: 501 };
  }
}

function capture(req: IncomingMessage, body: Buffer): Answer {
  const mail = JSON.parse(body.toString()) as {
    to: { email: string }[];
    subject: string;
    textContent: string;
  };
  if (!req.headers['api-key'] || !mail.to[0]) return json({ code: 'unauthorized' }, 401);
  mailbox.push({ to: mail.to[0].email, subject: mail.subject, text: mail.textContent });
  return json({ messageId: `<e2e-${mailbox.length}@example.com>` }, 201);
}

async function support(req: IncomingMessage): Promise<Answer> {
  const chunks: Buffer[] = [];
  for await (const part of req) chunks.push(part as Buffer);
  const body = Buffer.concat(chunks);
  const url = new URL(req.url ?? '/', 'http://local');
  if (url.pathname === '/healthz') return json({ status: 'ok' });
  if (url.pathname === '/v3/smtp/email' && req.method === 'POST') return capture(req, body);
  if (url.pathname === '/mail')
    return json(mailbox.filter((mail) => mail.to === url.searchParams.get('to')));
  const route = /^\/providers\/([^/]+)(\/.*)$/.exec(url.pathname);
  if (!route) return { status: 404 };
  return provider(req, route[1]!, new URL(route[2]! + url.search, 'http://local'), body);
}

function start() {
  assertSyntheticBuild();
  createServer(serveWeb(deployedHeaders())).listen(WEB_PORT, HOST);
  createServer((req, res) => {
    support(req)
      .catch((error: unknown): Answer => {
        console.error('Stand-in failed', error);
        return { status: 500 };
      })
      .then(({ status = 200, type, headers, body }) => {
        res.writeHead(status, { ...(type ? { 'content-type': type } : {}), ...headers });
        res.end(body);
      });
  }).listen(SUPPORT_PORT, HOST);
}

start();
