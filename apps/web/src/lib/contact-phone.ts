const MIN_DIGITS = 10;
// The rest mirrors the server (apps/api/app/schemas/host_application.py).
const MAX_DIGITS = 15;
const MAX_LENGTH = 20;
const SERVER_FORMAT = /^[0-9+\-\s()]+$/;

/** Keeps digits, spaces, hyphens and one leading plus. Everything else cannot be entered. */
export function cleanPhoneInput(value: string): string {
  const kept = value
    .replace(/\s/g, ' ')
    .replace(/[^0-9+ -]/g, '')
    .trimStart();
  return (kept.startsWith('+') ? '+' : '') + kept.replace(/\+/g, '');
}

/** What is wrong with a contact number, or null when the server will accept it. */
export function contactPhoneError(value: string): string | null {
  const phone = value.trim();
  const digits = phone.replace(/\D/g, '').length;
  if (!phone) return 'Enter a contact phone number.';
  if (!SERVER_FORMAT.test(phone))
    return 'Use only digits, spaces, hyphens and a leading + in the contact phone number.';
  if (digits < MIN_DIGITS)
    return `Enter a contact phone number with at least ${MIN_DIGITS} digits, such as +91 98765 43210.`;
  if (digits > MAX_DIGITS || phone.length > MAX_LENGTH)
    return 'This contact phone number is too long. Check for extra digits or spaces.';
  // The server refuses these because they look like a full Aadhaar number.
  if (digits === 12 && !phone.startsWith('+91'))
    return 'Start a 12-digit contact phone number with +91, such as +91 98765 43210.';
  return null;
}
