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

const INDIAN_CODE = /^\+91[ -]*/;

/** Whether the field shows +91 in front of this number. Another country's number has its own code. */
export const showsIndianCode = (phone: string): boolean =>
  !phone.startsWith('+') || INDIAN_CODE.test(phone);

/** The part of a number that is typed after the +91 in front of the field. */
export const withoutIndianCode = (phone: string): string => phone.replace(INDIAN_CODE, '');

/** The number to store for what was typed after that +91, so that the code on screen is kept. */
export function withIndianCode(typed: string): string {
  const phone = cleanPhoneInput(typed);
  return !phone || phone.startsWith('+') ? phone : `+91 ${phone}`;
}

/** What is wrong with a contact number, or null when the server will accept it. */
export function contactPhoneError(value: string): string | null {
  const phone = value.trim();
  const digits = phone.replace(/\D/g, '').length;
  if (!phone) return 'Enter a contact phone number.';
  if (!SERVER_FORMAT.test(phone))
    return 'Use only digits, spaces, hyphens and a leading + in the contact phone number.';
  // The country code does not count towards an Indian number.
  const national = INDIAN_CODE.test(phone) ? digits - 2 : null;
  if ((national ?? digits) < MIN_DIGITS)
    return `Enter a contact phone number with at least ${MIN_DIGITS} digits, such as +91 98765 43210.`;
  // Never corrected for the host: dropping a leading 0 or 91 could store somebody else's number.
  if (national !== null && national > MIN_DIGITS)
    return `Enter only the ${MIN_DIGITS} digits after +91, without a leading 0 or a second 91.`;
  if (digits > MAX_DIGITS || phone.length > MAX_LENGTH)
    return 'This contact phone number is too long. Check for extra digits or spaces.';
  // The server refuses these because they look like a full Aadhaar number.
  if (digits === 12 && !phone.startsWith('+91'))
    return 'Start a 12-digit contact phone number with +91, such as +91 98765 43210.';
  return null;
}
