jest.mock('expo-constants', () => ({ expoConfig: { scheme: 'dormiostay' } }));
import { PRIVACY_VERSION, TERMS_VERSION } from '../../../legal-content';
import { getMyProfileApi, updateMyProfileApi } from '../lib/profile-api';
import { apiClient } from '../lib/client';
import {
  fetchMeApi,
  forgotPasswordApi,
  loginApi,
  logoutApi,
  resendVerificationApi,
  resetPasswordSchema,
  resetPasswordApi,
  signupApi,
  verifyEmailApi,
} from '../lib/auth-api';
import { redirectSystemPath } from '../../app/+native-intent';

jest.mock('../lib/client', () => ({ apiClient: jest.fn() }));
const request = jest.mocked(apiClient);
const token = 'x'.repeat(43);
const user = {
  id: '35042d01-8687-4c8e-9a27-836cf71f4afb',
  role: 'tenant',
  email: 't@example.test',
  status: 'active',
  email_verified: true,
  created_at: '2026-01-02T00:00:00Z',
};
const account = {
  email: user.email,
  full_name: 'Example user',
  role: 'tenant' as const,
  password: 'example-only',
  terms_version: TERMS_VERSION,
  privacy_version: PRIVACY_VERSION,
};
beforeEach(() => request.mockReset());

it('uses endpoint-specific native bodies and credential selection', async () => {
  request.mockResolvedValueOnce(user);
  await signupApi(account);
  request.mockResolvedValueOnce({ token, user });
  await loginApi(account, token);
  request.mockResolvedValueOnce({ user, profile: null });
  await fetchMeApi(token);
  request.mockResolvedValueOnce({ status: 'ok' });
  await logoutApi(token);
  request.mockResolvedValue({ status: 'ok', message: 'Request received' });
  await verifyEmailApi(token);
  await resendVerificationApi(user.email);
  await forgotPasswordApi(user.email);
  await resetPasswordApi(token, account.password);
  expect(
    request.mock.calls.map(([path, options]) => [
      path,
      options?.method,
      options?.skipAuth,
      options?.bearer,
      options?.body,
    ]),
  ).toEqual([
    ['/auth/signup', 'POST', true, undefined, account],
    [
      '/auth/login',
      'POST',
      undefined,
      token,
      { email: user.email, password: account.password, client_type: 'native' },
    ],
    ['/auth/me', 'GET', undefined, token, undefined],
    ['/auth/logout', 'POST', undefined, token, undefined],
    ['/auth/verify-email', 'POST', true, undefined, { token }],
    ['/auth/resend-verification', 'POST', true, undefined, { email: user.email }],
    ['/auth/forgot-password', 'POST', true, undefined, { email: user.email }],
    ['/auth/reset-password', 'POST', true, undefined, { token, new_password: account.password }],
  ]);
  for (const [, options] of request.mock.calls)
    expect(options?.headers).toEqual({ 'X-Client-Type': 'native' });
});

it.each([{ role: 'unexpected' }, { status: 'banned' }, { email_verified: 'false' }, { id: '' }])(
  'rejects malformed or inactive identity %o',
  async (change) => {
    request.mockResolvedValue({ user: { ...user, ...change }, profile: null });
    await expect(fetchMeApi(token)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  },
);

it('requires explicit successful revocation and excludes administrators', async () => {
  request
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ token, user: { ...user, role: 'admin' } });
  await expect(logoutApi(token)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  await expect(loginApi(account)).rejects.toMatchObject({ code: 'ADMIN_NATIVE_ACCESS_DISALLOWED' });
});

it.each([
  'https://dormiostay.com:8443/reset-password#token=',
  'https://other.test/reset-password#token=',
  'https://dormiostay.com/%72eset-password#token=',
  'https://dormiostay.com/admin#token=',
  'https://dormiostay.com/a/../reset-password#token=',
  'https://dormiostay.com/reset-password?token=a#token=',
  'https://dormiostay.com/reset-password#token=duplicate&token=',
  'broken#token=',
])('discards invalid native ingress %s', (prefix) => {
  expect(redirectSystemPath({ path: prefix + token, initial: false })).toBe('/');
});

it('measures native password limits in Unicode code points', () => {
  for (const [length, valid] of [
    [9, false],
    [10, true],
    [128, true],
    [129, false],
  ] as const) {
    const password = '🏔'.repeat(length);
    expect(resetPasswordSchema.safeParse({ password, confirmPassword: password }).success).toBe(
      valid,
    );
  }
});
it('keeps preview action credentials out of the production client', () => {
  expect(
    redirectSystemPath({
      path: 'https://preview.dormiostay.com/reset-password#token=' + token,
      initial: true,
    }),
  ).toBe('/');
});

it('passes the validated Bearer and cancellation signal to the profile transport', async () => {
  const signal = new AbortController().signal;
  await getMyProfileApi(token, signal);
  await updateMyProfileApi({ phone: null }, token, signal);
  expect(request.mock.calls).toEqual([
    ['/users/me/profile', { bearer: token, signal }],
    ['/users/me/profile', { method: 'PATCH', bearer: token, signal, body: { phone: null } }],
  ]);
});
