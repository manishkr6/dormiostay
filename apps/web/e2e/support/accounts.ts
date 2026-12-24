// The synthetic accounts and listings of `apps/api/tests/e2e/seed.py`, and their TOTP codes.
import { createHash, createHmac } from 'node:crypto';

export const PASSWORD = 'SyntheticStay#2026';
export const SUPPORT_ORIGIN = 'http://127.0.0.1:4174';

export const LISTING = {
  search: 'Kanchenjunga Student House',
  other: 'Teesta Study Residency',
  reported: 'Misleading Photo Lodge',
  awaiting: 'Awaiting Approval House',
  draft: 'Photo Draft House',
} as const;

export const email = (role: 'admin' | 'owner' | 'tenant', name: string) =>
  `${role}.${name}@example.com`;

/** RFC 6238 code; `ahead` selects a later 30-second step, because each step works only once. */
export function totp(key: Buffer, ahead = 0): string {
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + ahead));
  const digest = createHmac('sha1', key).update(step).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export const seededKey = (admin: string) =>
  createHash('sha1').update(`dormiostay-e2e:${admin}`).digest();

/** Decodes the Base32 key that an authenticator app would read from the enrolment page. */
export function base32(text: string): Buffer {
  const bits = [...text.replace(/[\s=]/g, '')]
    .map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'))
    .join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

/**
 * Waits for the newest captured email to `to` and returns the path of the application link in it.
 * Deployed environments always write `https:` links, and the local server speaks only HTTP.
 */
export async function emailedLink(to: string, path: string): Promise<string> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const response = await fetch(`${SUPPORT_ORIGIN}/mail?to=${encodeURIComponent(to)}`);
    const mails = (await response.json()) as { text: string }[];
    const link = mails
      .flatMap((mail) => mail.text.match(/https?:\/\/\S+/g) ?? [])
      .filter((url) => url.startsWith(`https://127.0.0.1:4173${path}#`))
      .at(-1);
    if (link) return link.slice('https://127.0.0.1:4173'.length);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email with a ${path} link arrived for ${to}`);
}
