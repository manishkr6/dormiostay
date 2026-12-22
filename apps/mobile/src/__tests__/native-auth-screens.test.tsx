jest.mock('expo-constants', () => ({ expoConfig: { scheme: 'dormiostay' } }));
import { redirectSystemPath } from '../../app/+native-intent';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import LoginScreen from '../../app/auth/login';
import SignupScreen from '../../app/auth/signup';
import VerifyEmailScreen from '../../app/auth/verify-email';
import ForgotPasswordScreen from '../../app/auth/forgot-password';
import ResetPasswordScreen from '../../app/auth/reset-password';
import { useAuth } from '../providers/auth-context';
import * as authApi from '../lib/auth-api';
import { extractAuthActionLink } from '../lib/linking';
import { ApiError } from '../lib/api-client';

jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
  useLocalSearchParams: jest.fn(),
}));

jest.mock('../providers/auth-context', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../lib/auth-api', () => {
  const actual = jest.requireActual('../lib/auth-api');
  return {
    ...actual,
    signupApi: jest.fn(),
    verifyEmailApi: jest.fn(),
    resendVerificationApi: jest.fn(),
    forgotPasswordApi: jest.fn(),
    resetPasswordApi: jest.fn(),
  };
});

const mockedUseRouter = jest.mocked(useRouter);
const mockedUseParams = jest.mocked(useLocalSearchParams);
const mockedUseAuth = jest.mocked(useAuth);
const mockedAuthApi = jest.mocked(authApi);

describe('Native Auth Screens & Deep-Link Security (T-14M)', () => {
  const mockReplace = jest.fn();
  const mockPush = jest.fn();
  const mockSetParams = jest.fn();
  const mockLogin = jest.fn();
  const mockLogout = jest.fn();
  const mockRefreshSession = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseRouter.mockReturnValue({
      replace: mockReplace,
      push: mockPush,
      setParams: mockSetParams,
    } as unknown as ReturnType<typeof useRouter>);
    mockedUseParams.mockReturnValue({});
    mockedUseAuth.mockReturnValue({
      status: 'guest',
      user: null,
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: mockLogin,
      logout: mockLogout,
      syncProfile: jest.fn(),
      credentialForUser: () => 'fixture',
      refreshSession: mockRefreshSession,
    });
  });

  const renderScreen = (ui: React.ReactElement) =>
    render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, left: 0, right: 0, bottom: 34 },
        }}
      >
        {ui}
      </SafeAreaProvider>,
    );

  it('renders approved Login screen with two-colour DormioStay wordmark and toggles password visibility', async () => {
    const { getAllByLabelText, getByLabelText, getByText } = await renderScreen(<LoginScreen />);
    expect(getByText('Sign in to your account')).toBeTruthy();
    expect(getAllByLabelText('DormioStay')).toHaveLength(2);

    const passwordInput = getByLabelText('Password');
    expect(passwordInput.props.secureTextEntry).toBe(true);
    expect(passwordInput.props.autoComplete).toBe('password');
    expect(passwordInput.props.textContentType).toBe('password');
    expect(passwordInput.props.contextMenuHidden).not.toBe(true);
    await fireEvent.press(getByLabelText('Show password'));
    expect(getByLabelText('Password').props.secureTextEntry).toBe(false);
  });

  // T-32M D3: only an account's own exact report path skips the email verification redirect.
  it.each([
    ['tenant', '/tenant/reports', '/tenant/reports'],
    ['owner', '/owner/reports', '/owner/reports'],
    ['tenant', '/owner/reports', '/auth/verify-email'],
    ['owner', '/tenant/reports', '/auth/verify-email'],
    ['tenant', '/tenant/profile', '/auth/verify-email'],
    ['tenant', '/tenant/visits', '/auth/verify-email'],
    ['owner', '/owner/account', '/auth/verify-email'],
    ['owner', '/owner/notifications', '/auth/verify-email'],
    ['tenant', '/tenant/reports/', '/auth/verify-email'],
    ['tenant', '/tenant//reports', '/auth/verify-email'],
    ['owner', '/owner/reports?', '/auth/verify-email'],
    ['owner', '/owner/reports#', '/auth/verify-email'],
    ['owner', 'https://dormiostay.com/owner/reports', '/auth/verify-email'],
    ['tenant', ' /tenant/reports', '/auth/verify-email'],
    ['owner', '/owner/reports ', '/auth/verify-email'],
    ['tenant', '/TENANT/REPORTS', '/auth/verify-email'],
    ['owner', '/Owner/Reports', '/auth/verify-email'],
    ['tenant', '/tenant/%72eports', '/auth/verify-email'],
    ['owner', '/owner/reports%2F', '/auth/verify-email'],
    ['admin', '/admin/reports', '/auth/verify-email'],
    ['admin', '/tenant/reports', '/auth/verify-email'],
    ['tenant', '/tenant/reports', '/auth/verify-email', 'suspended'],
    ['owner', '/owner/reports', '/auth/verify-email', 'suspended'],
  ])(
    'after an unverified %s signs in with returnTo %s, opens %s',
    async (role, returnTo, destination, accountStatus = 'active') => {
      mockedUseParams.mockReturnValue({ returnTo });
      const ui = await renderScreen(<LoginScreen />);
      await fireEvent.changeText(ui.getByLabelText('Email address'), 'user@dormiostay.in');
      await fireEvent.changeText(ui.getByLabelText('Password'), 'StrongPass#2026');
      mockLogin.mockImplementationOnce(async () => {
        mockedUseAuth.mockReturnValue({
          ...mockedUseAuth(),
          status: 'authenticated',
          user: {
            id: 'u1',
            email: 'user@dormiostay.in',
            role: role as authApi.UserRole,
            status: accountStatus,
            email_verified: false,
            created_at: '2026-01-01T00:00:00Z',
          },
        });
      });
      await fireEvent.press(ui.getByLabelText('Sign in to DormioStay'));
      await waitFor(() => expect(mockReplace).toHaveBeenCalled());
      expect(mockLogin).toHaveBeenCalledTimes(1);
      expect(mockReplace.mock.calls).toEqual([[destination]]);
    },
  );

  it('blocks Admin native login error cleanly on LoginScreen', async () => {
    mockLogin.mockRejectedValueOnce(
      new ApiError('ADMIN_NATIVE_ACCESS_DISALLOWED', 'Admin denied', 403),
    );
    const { getByLabelText, findByText } = await renderScreen(<LoginScreen />);

    await fireEvent.changeText(getByLabelText('Email address'), 'admin@dormiostay.in');
    await fireEvent.changeText(getByLabelText('Password'), 'StrongPass#2026');
    await fireEvent.press(getByLabelText('Sign in to DormioStay'));

    expect(
      await findByText('Administrator accounts must sign in on the DormioStay Web portal.'),
    ).toBeTruthy();
  });

  it('renders SignupScreen with Tenant/Owner selector and authoritative 10-char password requirement', async () => {
    mockedAuthApi.signupApi.mockResolvedValueOnce({
      id: 'u2',
      email: 'owner@dormiostay.in',
      role: 'owner',
      status: 'active',
      email_verified: false,
      created_at: '2026-01-01T00:00:00Z',
    });

    const {
      findByText,
      getByLabelText,
      getByPlaceholderText,
      getByText,
      queryByLabelText,
      queryByText,
    } = await renderScreen(<SignupScreen />);
    expect(getByPlaceholderText('Create a password')).toBeTruthy();
    expect(getByText('Minimum 10 characters')).toBeTruthy();
    expect(queryByText('Password requirements:')).toBeNull();
    expect(queryByLabelText('Password length valid')).toBeNull();
    expect(queryByText('Passwords match')).toBeNull();

    await fireEvent.press(getByLabelText('Property Owner'));
    await fireEvent.changeText(getByLabelText('Full name'), 'Pema Wangchuk');
    await fireEvent.changeText(getByLabelText('Email address'), 'owner@dormiostay.in');

    // Exceeding 128 chars shows max-length error immediately
    await fireEvent.changeText(getByLabelText('Password'), 'a'.repeat(129));
    expect(getByText('Password must be at most 128 characters.')).toBeTruthy();

    // Valid 10-128 char password shows green check; match feedback still hidden until confirm entered
    await fireEvent.changeText(getByLabelText('Password'), 'StrongPass#2026');
    expect(getByLabelText('Password length valid')).toBeTruthy();
    expect(queryByText('Passwords match')).toBeNull();

    // Mismatch then match feedback
    await fireEvent.changeText(getByLabelText('Confirm password'), 'Mismatch');
    expect(getByText('Passwords do not match.')).toBeTruthy();

    await fireEvent.changeText(getByLabelText('Confirm password'), 'StrongPass#2026');
    expect(getByText('Passwords match')).toBeTruthy();

    // Terms & Privacy checkbox starts unchecked and blocks submission
    const termsCheckbox = getByLabelText(
      'I acknowledge the Terms and Privacy previews. Final documents are pending.',
    );
    expect(termsCheckbox.props.accessibilityState).toEqual({ checked: false });
    await fireEvent.press(getByLabelText('Create account'));
    expect(await findByText('Acknowledge the previews to continue.')).toBeTruthy();
    expect(mockedAuthApi.signupApi).not.toHaveBeenCalled();

    // Independently review Terms of Service and Privacy Policy without losing form data
    await fireEvent.press(getByLabelText('Terms of Service'));
    expect(getByText(/Account & Role Responsibilities/)).toBeTruthy();
    await fireEvent.press(getByLabelText('Done reading'));

    await fireEvent.press(getByLabelText('Privacy Policy'));
    expect(getByText(/Session & Device Storage/)).toBeTruthy();
    await fireEvent.press(getByLabelText('Done reading'));

    expect(getByLabelText('Full name').props.value).toBe('Pema Wangchuk');
    expect(getByLabelText('Email address').props.value).toBe('owner@dormiostay.in');

    // Accept Terms and Privacy and submit exact backend SignupRequest payload
    await fireEvent.press(termsCheckbox);
    expect(termsCheckbox.props.accessibilityState).toEqual({ checked: true });
    await fireEvent.press(getByLabelText('Create account'));

    await waitFor(() => {
      expect(mockedAuthApi.signupApi).toHaveBeenCalledWith({
        role: 'owner',
        full_name: 'Pema Wangchuk',
        email: 'owner@dormiostay.in',
        password: 'StrongPass#2026',
      });
      expect(mockReplace).toHaveBeenCalledWith({
        pathname: '/auth/verify-email',
        params: { email: 'owner@dormiostay.in' },
      });
    });
  });

  it('receives a verification link before route parsing and requires explicit POST', async () => {
    expect(
      redirectSystemPath({
        path: 'https://dormiostay.com/verify-email#token=verify_secret_token_123456',
        initial: true,
      }),
    ).toBe('/auth/verify-email');
    mockedAuthApi.verifyEmailApi.mockResolvedValueOnce({
      status: 'ok',
      message: 'Email verified!',
    });

    const { getByLabelText, findByText } = await renderScreen(<VerifyEmailScreen />);
    await waitFor(() => {
      expect(mockSetParams).not.toHaveBeenCalled();
    });
    expect(mockedAuthApi.verifyEmailApi).not.toHaveBeenCalled();

    await fireEvent.press(getByLabelText('Verify Email Address'));
    expect(await findByText('Email verified!')).toBeTruthy();
  });

  it('shows generic response on ForgotPasswordScreen and preserves unrelated sessions on reset', async () => {
    mockedAuthApi.forgotPasswordApi.mockResolvedValueOnce({
      status: 'ok',
      message: 'If that email exists, we sent a link.',
    });
    const forgot = await renderScreen(<ForgotPasswordScreen />);
    await fireEvent.changeText(forgot.getByLabelText('Email address'), 'student@icfai.edu.in');
    await fireEvent.press(forgot.getByLabelText('Send reset instructions'));
    expect(await forgot.findByText('Reset request received')).toBeTruthy();

    expect(
      redirectSystemPath({
        path: 'https://dormiostay.com/reset-password#token=reset_secret_token_123456',
        initial: false,
      }),
    ).toBe('/auth/reset-password');
    mockedAuthApi.resetPasswordApi.mockResolvedValueOnce({
      status: 'ok',
      message: 'Password updated',
    });
    mockLogout.mockResolvedValueOnce({ serverRevoked: true });

    const reset = await renderScreen(<ResetPasswordScreen />);
    await waitFor(() => {
      expect(mockSetParams).not.toHaveBeenCalled();
    });
    await fireEvent.changeText(reset.getByLabelText('New password'), 'NewStrongPass#2026');
    await fireEvent.changeText(reset.getByLabelText('Confirm new password'), 'NewStrongPass#2026');
    await fireEvent.press(reset.getByLabelText('Update password'));
    expect(await reset.findByText('Password updated successfully!')).toBeTruthy();
    expect(mockLogout).not.toHaveBeenCalled();
    expect(mockRefreshSession).toHaveBeenCalled();
  });

  it('validates allowlisted action links and rejects untrusted hosts', () => {
    expect(
      extractAuthActionLink('https://dormiostay.com/verify-email#token=verify_token_1234567890'),
    ).toEqual({
      route: '/auth/verify-email',
      token: 'verify_token_1234567890',
    });
    expect(
      extractAuthActionLink('dormiostay://reset-password?token=reset_token_1234567890'),
    ).toEqual({
      route: '/auth/reset-password',
      token: 'reset_token_1234567890',
    });
    expect(
      extractAuthActionLink('https://evil.example/verify-email#token=verify_token_1234567890'),
    ).toBeNull();
    expect(extractAuthActionLink('https://dormiostay.com/verify-email#token=short')).toBeNull();
  });
  it.each(['TOKEN_ALREADY_USED', 'TOKEN_EXPIRED'])(
    'retires a rejected verification link on %s and accepts a new link on the mounted screen',
    async (code) => {
      const link = (suffix: string) =>
        redirectSystemPath({
          path: 'https://dormiostay.com/verify-email#token=synthetic_fixture_' + suffix,
          initial: false,
        });
      link('first');
      mockedAuthApi.verifyEmailApi.mockRejectedValueOnce(
        new ApiError(code, 'Request a new verification link.', 400),
      );
      const ui = await renderScreen(<VerifyEmailScreen />);
      await fireEvent.press(ui.getByLabelText('Verify Email Address'));
      expect(await ui.findByText('Request a new verification link.')).toBeTruthy();
      expect(ui.queryByLabelText('Verify Email Address')).toBeNull();
      await act(async () => {
        link('second');
      });
      expect(ui.getByLabelText('Verify Email Address')).toBeTruthy();
      expect(mockedAuthApi.verifyEmailApi).toHaveBeenCalledTimes(1);
    },
  );

  it('renders a recovery rate limit with the backend retry interval', async () => {
    mockedAuthApi.forgotPasswordApi.mockRejectedValueOnce(
      new ApiError('RATE_LIMITED', 'Limit', 429, {}, undefined, '45'),
    );
    const ui = await renderScreen(<ForgotPasswordScreen />);
    await fireEvent.changeText(ui.getByLabelText('Email address'), 'student@example.test');
    await fireEvent.press(ui.getByLabelText('Send reset instructions'));
    expect(
      await ui.findByText('Too many requests. Please wait 45 seconds and try again.'),
    ).toBeTruthy();
  });

  it.each(['TOKEN_EXPIRED', 'TOKEN_ALREADY_USED'] as const)(
    'retires %s on ResetPasswordScreen, blocks resubmission, and accepts a fresh valid link',
    async (code) => {
      redirectSystemPath({
        path: 'https://dormiostay.com/reset-password#token=rejected_reset_token_1234567890',
        initial: false,
      });
      mockedAuthApi.resetPasswordApi.mockRejectedValueOnce(new ApiError(code, 'Rejected', 400));

      const ui = await renderScreen(<ResetPasswordScreen />);
      await fireEvent.changeText(ui.getByLabelText('New password'), 'NewStrongPass#2026');
      await fireEvent.changeText(ui.getByLabelText('Confirm new password'), 'NewStrongPass#2026');
      await fireEvent.press(ui.getByLabelText('Update password'));

      expect(await ui.findByText('Reset link is missing or invalid')).toBeTruthy();
      expect(ui.queryByLabelText('Update password')).toBeNull();
      expect(mockedAuthApi.resetPasswordApi).toHaveBeenCalledTimes(1);

      await act(async () => {
        redirectSystemPath({
          path: 'https://dormiostay.com/reset-password#token=fresh_valid_reset_token_1234567',
          initial: false,
        });
      });

      mockedAuthApi.resetPasswordApi.mockResolvedValueOnce({
        status: 'ok',
        message: 'Password updated',
      });
      await fireEvent.changeText(ui.getByLabelText('New password'), 'FreshStrongPass#2026');
      await fireEvent.changeText(ui.getByLabelText('Confirm new password'), 'FreshStrongPass#2026');
      await fireEvent.press(ui.getByLabelText('Update password'));

      expect(await ui.findByText('Password updated successfully!')).toBeTruthy();
      expect(mockedAuthApi.resetPasswordApi).toHaveBeenCalledTimes(2);
      expect(mockedAuthApi.resetPasswordApi).toHaveBeenLastCalledWith(
        'fresh_valid_reset_token_1234567',
        'FreshStrongPass#2026',
      );
      expect(mockRefreshSession).toHaveBeenCalled();
    },
  );
});
