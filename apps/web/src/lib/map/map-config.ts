// T-26 browser map configuration. Only the restricted browser key VITE_GEOAPIFY_MAP_KEY is ever
// read here; the server GEOAPIFY_API_KEY never reaches the browser bundle.

/** Gangtok, used only as the empty-result viewport; never a property location. */
export const DEFAULT_MAP_CENTER: [number, number] = [88.6138, 27.3314];
export const DEFAULT_MAP_ZOOM = 12;
export const MAP_MAX_ZOOM = 18;
export const FIT_MAX_ZOOM = 15;
export const CLUSTER_RADIUS_PX = 52;
export const STYLE_LOAD_TIMEOUT_MS = 20_000;

/**
 * Required Web credits (Frontend Specification, Geoapify section). A style's own source
 * attribution satisfies a credit only through a link (`<a href>`) that:
 *  - points to an approved destination: `https:`, an exact approved hostname and, where the
 *    credit requires one, the approved path;
 *  - is part of one occurrence of the complete required wording (`wording`), read from the link
 *    text plus the adjacent text up to the nearest `|` separator: the phrase must contain the
 *    link's whole visible text, and the source name (`name`) inside that phrase must lie within
 *    the link. So the style's `Powered by <a href="https://www.geoapify.com/">Geoapify</a>` is
 *    recognised, while wording that merely sits near an unrelated link to the same site is not.
 * Anything else, including a correct link elsewhere in the attribution, leaves the credit
 * missing, and the application then shows its own canonical credit.
 */
export const REQUIRED_MAP_CREDITS = [
  {
    html: '<a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Powered by Geoapify</a>',
    wording: /\bpowered\s+by\s+geoapify\b/gi,
    name: /geoapify/i,
    hosts: ['www.geoapify.com', 'geoapify.com'],
    path: null,
  },
  {
    html: '<a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a>',
    wording: /©\s*openmaptiles\b/gi,
    name: /openmaptiles/i,
    hosts: ['openmaptiles.org', 'www.openmaptiles.org'],
    path: null,
  },
  {
    html: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>',
    wording: /©\s*openstreetmap\s+contributors\b/gi,
    name: /openstreetmap/i,
    hosts: ['www.openstreetmap.org', 'openstreetmap.org'],
    path: /^\/copyright\/?$/,
  },
] as const;

/** Every required credit, as shown when the style provides none of them. */
export const MAP_ATTRIBUTION_HTML = REQUIRED_MAP_CREDITS.map((c) => c.html).join(' | ');

type RequiredCredit = (typeof REQUIRED_MAP_CREDITS)[number];

function linkSatisfies(link: Element, credit: RequiredCredit): boolean {
  let url: URL;
  try {
    url = new URL(link.getAttribute('href') ?? '');
  } catch {
    return false;
  }
  if (
    url.protocol !== 'https:' ||
    !(credit.hosts as readonly string[]).includes(url.hostname) ||
    url.port !== '' ||
    (credit.path !== null && !credit.path.test(url.pathname))
  ) {
    return false;
  }
  // The link text and its adjacent sibling text up to the nearest `|`, whitespace collapsed.
  const sibling = (node: ChildNode | null) =>
    node?.nodeType === 3 ? (node.textContent ?? '') : '';
  const collapse = (text: string) => text.replace(/\s+/g, ' ');
  const before = collapse(sibling(link.previousSibling).split('|').pop() ?? '');
  const text = collapse(link.textContent ?? '');
  const segment = before + text + collapse(sibling(link.nextSibling).split('|')[0] ?? '');
  // The link's visible text, without surrounding spaces, as offsets into the segment.
  const start = before.length + (text.length - text.trimStart().length);
  const end = before.length + text.trimEnd().length;
  if (end <= start) return false;
  for (const phrase of segment.matchAll(credit.wording)) {
    const from = phrase.index;
    const to = from + phrase[0].length;
    if (start < from || end > to) continue; // the phrase must contain the whole link text
    const name = credit.name.exec(phrase[0]);
    if (name && from + name.index >= start && from + name.index + name[0].length <= end) {
      return true; // the source name inside the phrase is inside the link
    }
  }
  return false;
}

/**
 * The credits the application must add to the style's own attribution so that every required
 * credit appears exactly once: those not confidently recognised in a style source (see
 * REQUIRED_MAP_CREDITS). Parsed with the browser's inert DOMParser; without one, every credit is
 * kept.
 */
export function missingMapCredits(sourceAttributions: readonly (string | undefined)[]): string[] {
  const all = REQUIRED_MAP_CREDITS.map((credit) => credit.html);
  if (typeof DOMParser === 'undefined') return all;
  const parser = new DOMParser();
  const links = sourceAttributions
    .filter((a): a is string => typeof a === 'string')
    .flatMap((a) => [...parser.parseFromString(a, 'text/html').body.querySelectorAll('a[href]')]);
  return REQUIRED_MAP_CREDITS.filter(
    (credit) => !links.some((link) => linkSatisfies(link, credit)),
  ).map((credit) => credit.html);
}

export function readBrowserMapKey(env: Record<string, unknown> = MAP_ENV): string {
  const raw = env.VITE_GEOAPIFY_MAP_KEY;
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Documented Geoapify Web style for public discovery: OSM Bright Smooth (`osm-bright-smooth`), a
 * geographically detailed base map with clear roads, green areas and prominent locality names
 * beneath the price markers. MapLibre then requests tiles itself. The owner wizard keeps
 * `osm-bright`.
 */
export function buildGeoapifyStyleUrl(browserKey: string): string {
  return `https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json?apiKey=${encodeURIComponent(browserKey)}`;
}

/**
 * The map's build-time configuration. Listing the variables (instead of passing the whole
 * `import.meta.env`) keeps unrelated values out of the bundle, and the `DEV` guard lets Vite drop
 * the fixture-style override entirely from production builds.
 */
const MAP_ENV: Record<string, unknown> = {
  PROD: import.meta.env.PROD,
  VITE_GEOAPIFY_MAP_KEY: import.meta.env.VITE_GEOAPIFY_MAP_KEY,
  VITE_MAP_FIXTURE_STYLE_URL: import.meta.env.DEV
    ? import.meta.env.VITE_MAP_FIXTURE_STYLE_URL
    : undefined,
};

/**
 * Development-only override so automated and visual checks can use a local fixture style without
 * provider calls. Ignored in production builds.
 */
export function readFixtureStyleUrl(env: Record<string, unknown> = MAP_ENV): string | null {
  if (env.PROD === true) return null;
  const raw = env.VITE_MAP_FIXTURE_STYLE_URL;
  return typeof raw === 'string' && raw.startsWith('/') ? raw : null;
}

export type MapConfiguration =
  | { ok: true; styleUrl: string; source: 'geoapify' | 'fixture' }
  | { ok: false; reason: 'missing-key' };

export function resolveMapConfiguration(env: Record<string, unknown> = MAP_ENV): MapConfiguration {
  const fixture = readFixtureStyleUrl(env);
  if (fixture) return { ok: true, styleUrl: fixture, source: 'fixture' };
  const key = readBrowserMapKey(env);
  return key
    ? { ok: true, styleUrl: buildGeoapifyStyleUrl(key), source: 'geoapify' }
    : { ok: false, reason: 'missing-key' };
}

export function isWebGLAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
