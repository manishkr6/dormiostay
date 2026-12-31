import { auditLabel, type AuditEntry } from './admin-overview-api';

export type AuditCategory =
  | 'system'
  | 'security'
  | 'report'
  | 'approval'
  | 'reinstated'
  | 'pending'
  | 'restriction'
  | 'update';

/** The badge of a row, and the category in an exported file. */
export const CATEGORY_LABELS: Record<AuditCategory, string> = {
  system: 'System',
  security: 'Security',
  report: 'Report',
  approval: 'Approval',
  reinstated: 'Reinstated',
  pending: 'Pending',
  restriction: 'Restriction',
  update: 'Update',
};

const VERBS: Record<string, string> = {
  approve: 'approved',
  create: 'created',
  deactivate: 'deactivated',
  reactivate: 'reactivated',
  reject: 'rejected',
  restore: 'restored',
  seed: 'seeded',
  suspend: 'suspended',
  update: 'updated',
};
// Actions that do not read well as "<thing> <verb>ed".
const TITLES: Record<string, string> = {
  admin_bootstrap_created: 'First admin account created',
  // Written only when an Admin completes a sign-in with an authenticator code.
  admin_mfa_verified: 'Admin signed in with MFA',
  'admin.verification_document.link_issued': 'Temporary document link issued to admin',
  'host_application.needs_info': 'Host application info requested',
  'property.request_changes': 'Property changes requested',
  // The listing is not live again: the owner has to submit it for a new approval.
  'property.restore': 'Property suspension lifted, changes requested',
  'property.verification_award': 'Property verification awarded',
  'property.verification_remove': 'Property verification removed',
  'report.action_required': 'Report marked action required',
  'report.investigating': 'Report under investigation',
  'review.hide': 'Review hidden',
  'review.restore': 'Review restored',
  'verification_document.confirmed': 'Verification document uploaded',
};

/** `property.approve` → `Property approved`, `admin_mfa_enabled` → `Admin MFA enabled` */
export function auditTitle(action: string): string {
  if (Object.hasOwn(TITLES, action)) return TITLES[action]!;
  const past = action.replace(/\.([a-z]+)$/, (whole, verb: string) =>
    Object.hasOwn(VERBS, verb) ? `.${VERBS[verb]}` : whole,
  );
  return auditLabel(past).replace(/\bmfa\b/gi, 'MFA');
}

/** The bed count that an owner confirmed as still right, or null for every other entry. */
export function confirmedBeds({ action, before, after }: AuditEntry): number | null {
  const beds = after?.available_beds;
  return action === 'room.availability_updated' &&
    typeof beds === 'number' &&
    before?.available_beds === beds
    ? beds
    : null;
}

/** The title of one entry. The same action also covers "Confirm still accurate". */
export const entryTitle = (entry: AuditEntry) =>
  confirmedBeds(entry) === null ? auditTitle(entry.action) : 'Room availability confirmed';

export function auditCategory({ actor, action }: Pick<AuditEntry, 'actor' | 'action'>) {
  const is = (pattern: RegExp) => pattern.test(action);
  if (actor && action === 'review.hide') return 'restriction' as const;
  if (actor && action === 'review.restore') return 'reinstated' as const;
  const category: AuditCategory =
    !actor || is(/\.seed$/)
      ? 'system'
      : is(/^admin[_.]/)
        ? 'security'
        : is(/^report\./)
          ? 'report'
          : is(/(approve|verification_award)$/)
            ? 'approval'
            : is(/^(owner|tenant)\.reactivated$/)
              ? 'reinstated'
              : is(/(needs_info|request_changes|restore|submitted)$/)
                ? 'pending'
                : is(/(reject|suspend(ed)?|deactivate|verification_remove)$/)
                  ? 'restriction'
                  : 'update';
  return category;
}

/** What an entry is about. It picks the colour and the icon of a row on the audit page. */
export type AuditSubject =
  'account' | 'recovery' | 'location' | 'category' | 'listing' | 'host' | 'report' | 'other';

const SUBJECTS: Record<string, AuditSubject> = {
  user: 'account',
  location: 'location',
  property_category: 'category',
  property: 'listing',
  room_configuration: 'listing',
  host_application: 'host',
  verification_document: 'host',
  report: 'report',
  review: 'report',
};

/** The target decides, except for recovery codes and for a refused or suspended account or listing. */
export function auditSubject(
  entry: Pick<AuditEntry, 'actor' | 'action' | 'target_type'>,
): AuditSubject {
  if (/^admin_recovery_code/.test(entry.action)) return 'recovery';
  const subject = Object.hasOwn(SUBJECTS, entry.target_type)
    ? SUBJECTS[entry.target_type]!
    : 'other';
  const moderated = subject === 'account' || subject === 'listing' || subject === 'host';
  return moderated && auditCategory(entry) === 'restriction' ? 'report' : subject;
}

const ist = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options });
const DAY = ist({ day: 'numeric', month: 'short', year: 'numeric' });
const WEEKDAY = ist({ weekday: 'long' });
const EXACT = ist({ dateStyle: 'medium', timeStyle: 'short' });
const CLOCK = ist({ timeStyle: 'short' });
// To the second, for the details of one entry.
const PRECISE = ist({ dateStyle: 'medium', timeStyle: 'medium' });
const UTC = ist({ dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' });

/** `Today · 27 Dec 2026`. Days start and end at midnight in IST. */
export function auditDay(iso: string, now: number): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  const day = DAY.format(date);
  const name =
    day === DAY.format(now)
      ? 'Today'
      : day === DAY.format(now - 86_400_000) // IST has no daylight saving time
        ? 'Yesterday'
        : WEEKDAY.format(date);
  return `${name} · ${day}`;
}

export function auditExactTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : `${EXACT.format(date)} IST`;
}

/** `27 Dec 2026, 7:28:05 pm IST` */
export function auditPreciseTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : `${PRECISE.format(date)} IST`;
}

export function auditUtcTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : `${UTC.format(date)} UTC`;
}

/** `7:28 pm`, in IST. */
export function auditClock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : CLOCK.format(date);
}

/** `22m ago`, or null when the entry is a week old or more: the exact time is then enough. */
export function auditRelativeTime(iso: string, now: number): string | null {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (Number.isNaN(minutes) || minutes >= 7 * 24 * 60) return null;
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / (24 * 60))}d ago`;
}

/**
 * `+91 98000 03210` → `••••3210`. This only hides the number on screen: the API response holds all
 * of it. A server-side reveal that is itself audited is an open follow-up.
 */
export function maskPhone(phone: string): string {
  return `••••${phone.replace(/\D/g, '').slice(-4)}`;
}

/** `Pema Lhamo` → `PL`; an email address gives its first letter. */
export function initials(name: string): string {
  const words = name.includes('@') ? [name] : name.trim().split(/\s+/);
  const ends = words.length > 1 ? [words[0], words.at(-1)] : words;
  return ends
    .map((word) => Array.from(word ?? '')[0] ?? '')
    .join('')
    .toUpperCase();
}

export function shortId(id: string): string {
  return id.length > 16 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

/** Catalogue snapshots carry a name, such as the location that was changed. */
export function targetName({ before, after }: Pick<AuditEntry, 'before' | 'after'>) {
  const name = after?.name ?? before?.name;
  return typeof name === 'string' && name.trim() ? name : null;
}

export type AuditTone = 'success' | 'warning' | 'error' | 'neutral';
export interface AuditChange {
  field: string;
  label: string;
  /** Null when the earlier snapshot leaves the field out. */
  from: string | null;
  /** Null when the later snapshot leaves the field out. */
  to: string | null;
  tone: AuditTone;
  isId: boolean;
}

const LABELS: Record<string, string> = {
  is_active: 'Status',
  verification_status: 'Verification',
  verified_by: 'Verified by ID',
  city_location_id: 'City ID',
  doc_type: 'Document type',
  content_type: 'File type',
  size_bytes: 'File size',
};
const STATES = new Set(['is_active', 'status', 'verification_status']);
const TONES: [AuditTone, RegExp][] = [
  ['success', /^(active|approved|verified|resolved|confirmed|published)$/i],
  [
    'warning',
    /^(pending.*|submitted|needs info|changes requested|action required|under investigation)$/i,
  ],
  ['error', /^(inactive|suspended|banned|rejected|removed|dismissed)$/i],
];

const readable = (code: string) => auditLabel(code).replace(/\bid\b/gi, 'ID');

function humanValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean')
    return field === 'is_active' ? (value ? 'Active' : 'Inactive') : value ? 'Yes' : 'No';
  if (field === 'review_version') return `v${String(value)}`;
  if (field === 'size_bytes' && typeof value === 'number')
    return value < 1_000_000
      ? `${Math.ceil(value / 1000)} KB`
      : `${(value / 1_000_000).toFixed(1)} MB`;
  if (Array.isArray(value))
    return value.length === 0 ? '—' : value.map((item) => humanValue('', item)).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  if (field.endsWith('_at')) return auditExactTime(String(value));
  // Codes such as `pending_review`. Names, IDs and free text stay as they are.
  const isCode = STATES.has(field) || ['type', 'doc_type', 'decision'].includes(field);
  return isCode ? readable(String(value)) : String(value);
}

/** Every approved field of both snapshots, in reading form. The target's own ID is left out. */
export function auditChanges({ before, after }: Pick<AuditEntry, 'before' | 'after'>) {
  const fields = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  fields.delete('id');
  return [...fields].map((field): AuditChange => {
    const read = (snapshot: Record<string, unknown> | null) =>
      snapshot && field in snapshot ? humanValue(field, snapshot[field]) : null;
    const from = read(before);
    const to = read(after);
    const value = to ?? from ?? '';
    return {
      field,
      label: LABELS[field] ?? readable(field),
      from,
      to,
      tone: STATES.has(field)
        ? (TONES.find(([, pattern]) => pattern.test(value))?.[0] ?? 'neutral')
        : 'neutral',
      isId: field.endsWith('_id') || field === 'verified_by',
    };
  });
}

export const isTransition = ({ from, to }: AuditChange) =>
  from !== null && to !== null && from !== to;

/** Report decisions that also acted on a listing or an account, which the title does not say. */
const SANCTIONS = new Set(['hide_listing', 'suspend_user', 'hide_review']);
const CATALOG = new Set(['amenity', 'institution', 'location', 'property_category']);

/** `Sichey · Neighbourhood · Active` for a catalogue entry that was just added, else null. */
export function createdSummary(entry: Pick<AuditEntry, 'before' | 'after' | 'target_type'>) {
  if (entry.before || !entry.after || !CATALOG.has(entry.target_type)) return null;
  const changes = auditChanges(entry);
  const values = ['name', 'type', 'is_active'].map(
    (field) => changes.find((change) => change.field === field)?.to,
  );
  return values.filter((value) => value && value !== '—').join(' · ') || null;
}

/** What a compact row can say; the drawer lists everything. */
export function rowChanges(entry: AuditEntry): AuditChange[] {
  if (createdSummary(entry)) return [];
  return auditChanges(entry).filter(
    (change) =>
      (isTransition(change) && !change.isId) ||
      (STATES.has(change.field) && change.from !== change.to) ||
      (change.field === 'sessions_revoked' && Number(change.to) > 0) ||
      change.field === 'doc_type' ||
      (change.field === 'decision' && SANCTIONS.has(String(entry.after?.decision))),
  );
}
