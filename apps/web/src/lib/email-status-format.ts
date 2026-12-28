import type { EmailStatusItem } from './email-status-api';

const formatter = (timeZone: string, options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-IN', { timeZone, ...options });
  return (iso: string) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? 'Unknown time' : format.format(date);
  };
};
/** `27 Dec, 8:14 pm` */
export const istTime = formatter('Asia/Kolkata', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});
export const istClock = formatter('Asia/Kolkata', { timeStyle: 'short' });

/** `now`, `34m`, `5h` or `3d`. */
export function age(iso: string, now: number): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (Number.isNaN(minutes)) return '–';
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (24 * 60))}d`;
}

export function initials(name: string): string {
  const words = name.includes('@') ? [name] : name.trim().split(/\s+/);
  const ends = words.length > 1 ? [words[0], words.at(-1)] : words;
  return ends
    .map((word) => Array.from(word ?? '')[0] ?? '')
    .join('')
    .toUpperCase();
}

/** The same address always gets the same tint. */
export function tintOf(email: string, tints: number): number {
  let hash = 0;
  for (const char of email.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % tints;
}

/** Without an email key or sender, the worker only marks a row as accepted. */
export const isSimulated = (item: EmailStatusItem) => item.error_code === 'SIMULATED_NOT_SENT';

/** The API reduces every provider error to one of these codes, so its text is never shown. */
const ERRORS: Record<string, string> = {
  PROVIDER_AUTH_FAILED: 'The email provider refused our credentials.',
  PROVIDER_RATE_LIMITED: 'The email provider asked us to slow down.',
  PROVIDER_UNREACHABLE: 'The email provider could not be reached.',
  PROVIDER_UNAVAILABLE: 'The email provider was not available.',
  PROVIDER_REJECTED: 'The email provider refused this email.',
  SENDER_NOT_CONFIGURED: 'The sender address is not set up.',
  MAX_ATTEMPTS_REACHED: 'Every attempt was used.',
  HARD_BOUNCE: 'The address does not accept email.',
  SOFT_BOUNCE: 'The mailbox could not take it, such as a full mailbox.',
  BOUNCED: 'The email came back.',
  BLOCKED: 'The recipient’s mail server blocked it.',
  MARKED_AS_SPAM: 'The recipient marked it as spam.',
  INVALID_ADDRESS: 'The address is not valid.',
  DELIVERY_ERROR: 'The email provider reported a delivery error.',
};
export const errorText = (code: string) => ERRORS[code] ?? 'The cause is not known.';

export interface TimelineStep {
  kind: 'added' | 'accepted' | 'delivered' | 'failed';
  label: string;
  detail: string;
  done: boolean;
}

const timeOf = (iso: string | null) => (iso ? `${istTime(iso)} IST` : 'Time not recorded');

function waiting(
  { status, attempts, max_attempts: max, send_after }: EmailStatusItem,
  now: number,
) {
  if (status === 'sending') return 'Sending now';
  if (new Date(send_after).getTime() > now)
    return `${attempts > 0 ? 'Next' : 'First'} attempt after ${istTime(send_after)} IST`;
  return attempts > 0
    ? `Waiting to retry · ${attempts} of ${max} attempts used`
    : 'Waiting for the email worker';
}

/** Only what the row records. A step without a stored time never gets an invented one. */
export function timeline(item: EmailStatusItem, now: number): TimelineStep[] {
  const { status } = item;
  const steps: TimelineStep[] = [
    { kind: 'added', label: 'Added to the outbox', detail: timeOf(item.created_at), done: true },
  ];
  if (isSimulated(item)) {
    const detail = `${timeOf(item.sent_at)} · no real email was sent`;
    return [...steps, { kind: 'accepted', label: 'Simulated', detail, done: true }];
  }
  const accepted =
    status === 'accepted_by_provider' || status === 'delivered' || item.sent_at !== null;
  // An email can fail before the provider accepts it, and then that step never happened.
  if (accepted || status !== 'failed')
    steps.push({
      kind: 'accepted',
      label: 'Accepted by provider',
      detail: accepted ? timeOf(item.sent_at) : waiting(item, now),
      done: accepted,
    });
  if (status === 'failed')
    steps.push({ kind: 'failed', label: 'Failed', detail: timeOf(item.failed_at), done: true });
  else {
    const done = status === 'delivered';
    const detail = done ? timeOf(item.delivered_at) : 'Not confirmed yet';
    steps.push({ kind: 'delivered', label: 'Delivered', detail, done });
  }
  return steps;
}
