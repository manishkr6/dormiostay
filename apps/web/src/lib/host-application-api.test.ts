import { afterEach, describe, expect, it, vi } from 'vitest';
import { parsePrivateStorageUrl, uploadDocumentDirectToR2 } from './host-application-api';

const R2 = 'https://acct.r2.cloudflarestorage.com/private/k.pdf';
const B2 = 'https://s3.us-east-005.backblazeb2.com/private/k.pdf';
const FILE = new Blob(['%PDF-1.4'], { type: 'application/pdf' });

const REFUSED = [
  'http://acct.r2.cloudflarestorage.com/k',
  'http://s3.us-east-005.backblazeb2.com/k',
  'https://s3.us-east-005.backblazeb2.com:8443/k',
  'https://user:pw@s3.us-east-005.backblazeb2.com/k',
  'https://s3.us-east-005.backblazeb2.com.evil.com/k',
  'https://s3.us-east-005.backblazeb2.com@evil.com/k',
  'https://evil.s3.us-east-005.backblazeb2.com/k',
  'https://s3xus-east-005.backblazeb2.com/k',
  'https://s3.us-east-5.backblazeb2.com/k',
  'https://f005.backblazeb2.com/file/k',
  'https://acct.r2.cloudflarestorage.com.evil.com/k',
  'https://evil.example/k',
  'not a url',
];

afterEach(() => vi.unstubAllGlobals());

describe('private document storage links', () => {
  it.each([R2, B2, 'https://s3.eu-central-003.backblazeb2.com/b/k'])('accepts %s', (url) => {
    expect(parsePrivateStorageUrl(url).href).toBe(url);
  });

  it.each(REFUSED)('refuses %s and sends no file to it', async (url) => {
    const send = vi.fn();
    vi.stubGlobal('fetch', send);
    expect(() => parsePrivateStorageUrl(url)).toThrow();
    await expect(uploadDocumentDirectToR2(url, FILE, 'application/pdf')).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['R2', `${R2}?X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost%3Bif-none-match`, true],
    ['another letter case', `${R2}?x-amz-signedheaders=Host;If-None-Match`, true],
    ['B2', `${B2}?X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost`, false],
    ['a similar header name', `${R2}?X-Amz-SignedHeaders=host%3Bx-if-none-match`, false],
    ['no signed headers', R2, false],
  ])('sends If-None-Match only when it is signed: %s', async (_name, url, signed) => {
    const send = vi.fn<typeof fetch>(async () => new Response(null));
    vi.stubGlobal('fetch', send);
    await uploadDocumentDirectToR2(url, FILE, 'application/pdf');
    expect(send.mock.calls[0]![0]).toBe(url);
    expect(send.mock.calls[0]![1]?.headers).toEqual({
      'Content-Type': 'application/pdf',
      ...(signed ? { 'If-None-Match': '*' } : {}),
    });
  });
});
