import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCsrfToken } from '../../lib/api-client';
import { LoginForm } from './LoginForm';
import { SignupForm } from './SignupForm';
import { VerifyEmailView } from './VerifyEmailView';
import { ForgotPasswordForm } from './ForgotPasswordForm';
import { ResetPasswordForm } from './ResetPasswordForm';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('Auth Forms', () => {
  beforeEach(() => {
    clearCsrfToken();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('LoginForm', () => {
    it('validates email and password inputs before submission', async () => {
      const user = userEvent.setup();
      const handleSuccess = vi.fn();

      render(
        <MemoryRouter>
          <LoginForm onSuccess={handleSuccess} />
        </MemoryRouter>,
      );

      await user.click(screen.getByRole('button', { name: 'Sign in to DormioStay' }));

      expect(await screen.findByText('Please enter a valid email address')).toBeInTheDocument();
      expect(await screen.findByText('Please enter your password')).toBeInTheDocument();
      expect(handleSuccess).not.toHaveBeenCalled();
    });

    it('submits valid credentials with CSRF and triggers success callback', async () => {
      const user = userEvent.setup();
      const handleSuccess = vi.fn();
      const mockUser = {
        id: '9a5acc0c-7c13-45ac-b35b-08b9c2f93735',
        email: 'student@icfai.edu.in',
        role: 'tenant',
        status: 'active',
        email_verified: true,
        created_at: '2026-12-03T00:00:00Z',
      };

      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ token: 'anon.csrf.token' }))
        .mockResolvedValueOnce(jsonResponse({ user: mockUser }));

      render(
        <MemoryRouter>
          <LoginForm onSuccess={handleSuccess} />
        </MemoryRouter>,
      );

      await user.type(screen.getByLabelText('Email address'), 'student@icfai.edu.in');
      await user.type(screen.getByLabelText('Password'), 'short');
      await user.click(screen.getByRole('button', { name: 'Sign in to DormioStay' }));

      await waitFor(() => {
        expect(handleSuccess).toHaveBeenCalledWith(mockUser);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const [url, request] = fetchMock.mock.calls[1]!;
      expect(url).toBe('/api/v1/auth/login');
      expect(request).toMatchObject({ method: 'POST', credentials: 'include', redirect: 'error' });
      expect(new Headers(request?.headers).get('X-CSRF-Token')).toBe('anon.csrf.token');
      expect(JSON.parse(String(request?.body))).toEqual({
        email: 'student@icfai.edu.in',
        password: 'short',
        client_type: 'web',
      });
      expect(screen.queryByRole('checkbox', { name: /remember me/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /google|facebook|apple/i })).toBeNull();
    });

    it('surfaces 429 rate-limit Retry-After and ADMIN_PORTAL_REQUIRED link', async () => {
      const user = userEvent.setup();
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ token: 'anon.csrf.token' }))
        .mockResolvedValueOnce(
          jsonResponse(
            {
              error: {
                code: 'ADMIN_PORTAL_REQUIRED',
                message: 'Admin accounts must authenticate through the dedicated admin portal.',
                fields: {},
              },
            },
            403,
          ),
        )
        .mockResolvedValueOnce(
          jsonResponse(
            { error: { code: 'RATE_LIMITED', message: 'Too many attempts', fields: {} } },
            429,
            { 'Retry-After': '45' },
          ),
        );

      render(
        <MemoryRouter>
          <LoginForm />
        </MemoryRouter>,
      );

      await user.type(screen.getByLabelText('Email address'), 'admin@dormiostay.in');
      await user.type(screen.getByLabelText('Password'), 'StrongPass#2026');
      await user.click(screen.getByRole('button', { name: 'Sign in to DormioStay' }));

      expect(
        await screen.findByRole('link', { name: /Administrator MFA Sign-In/i }),
      ).toHaveAttribute('href', '/admin/mfa');

      await user.click(screen.getByRole('button', { name: 'Sign in to DormioStay' }));
      expect(await screen.findByText(/wait 45 seconds/i)).toBeInTheDocument();
    });
  });

  describe('SignupForm', () => {
    it('allows toggling between student and property owner roles', async () => {
      const user = userEvent.setup();
      render(<SignupForm />);

      const studentBtn = screen.getByRole('button', { name: 'Student / Guest' });
      const ownerBtn = screen.getByRole('button', { name: 'Property Owner' });
      expect(studentBtn).toHaveAttribute('aria-pressed', 'true');

      await user.click(ownerBtn);
      expect(ownerBtn).toHaveAttribute('aria-pressed', 'true');
      expect(studentBtn).toHaveAttribute('aria-pressed', 'false');
    });

    it('validates password match and terms acceptance', async () => {
      const user = userEvent.setup();
      render(<SignupForm />);

      await user.type(screen.getByLabelText('Full name'), 'Rohit Gurung');
      await user.type(screen.getByLabelText('Email address'), 'rohit@icfai.edu.in');
      await user.type(screen.getByLabelText('Phone number (optional)'), '9800012345');
      await user.type(screen.getByLabelText('Password'), 'password1234');
      await user.type(screen.getByLabelText('Confirm password'), 'mismatch9999');

      await user.click(screen.getByRole('button', { name: 'Create account' }));

      expect(await screen.findByText('Passwords do not match')).toBeInTheDocument();
      expect(await screen.findByText('You must agree to the Terms of Use')).toBeInTheDocument();
      expect(screen.getByText('You must agree to the Privacy Policy')).toBeInTheDocument();
    });
  });

  describe('VerifyEmailView', () => {
    it('verifies token only on explicit button click and supports resend', async () => {
      const user = userEvent.setup();
      const handleVerified = vi.fn();

      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ token: 'anon.csrf.token' }))
        .mockResolvedValueOnce(
          jsonResponse({ status: 'ok', message: 'Email verified successfully!' }),
        );

      render(
        <VerifyEmailView
          email="test@icfai.edu.in"
          token="verify-secret-token"
          onVerified={handleVerified}
        />,
      );

      // Opening the page with a token does NOT auto-consume it
      expect(fetchMock).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Verify Email Address' }));

      await waitFor(() => {
        expect(handleVerified).toHaveBeenCalled();
      });
      expect(screen.getByText('Email verified successfully!')).toBeInTheDocument();
    });
  });

  describe('ForgotPasswordForm and ResetPasswordForm', () => {
    it('submits forgot password request with valid email', async () => {
      const user = userEvent.setup();
      const handleForgot = vi.fn();
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ token: 'anon.csrf.token' }))
        .mockResolvedValueOnce(jsonResponse({ status: 'ok', message: 'Request accepted.' }));

      render(<ForgotPasswordForm onSubmitSuccess={handleForgot} />);
      await user.type(screen.getByLabelText('Account Email'), 'student@icfai.edu.in');
      await user.click(screen.getByRole('button', { name: 'Send Reset Instructions' }));

      await waitFor(() => {
        expect(handleForgot).toHaveBeenCalledWith('student@icfai.edu.in');
      });
    });

    it('validates passwords and submits reset form with token', async () => {
      const user = userEvent.setup();
      const handleSuccess = vi.fn();
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ token: 'anon.csrf.token' }))
        .mockResolvedValueOnce(jsonResponse({ status: 'ok', message: 'Request accepted.' }));

      render(
        <MemoryRouter>
          <ResetPasswordForm token="reset-token-123" onSuccess={handleSuccess} />
        </MemoryRouter>,
      );
      await user.type(screen.getByLabelText('New Password'), 'NewStrongPassword123!');
      await user.type(screen.getByLabelText('Confirm New Password'), 'NewStrongPassword123!');
      await user.click(screen.getByRole('button', { name: 'Update Password' }));

      await waitFor(() => {
        expect(handleSuccess).toHaveBeenCalled();
      });
      expect(screen.getByText('Password updated successfully!')).toBeInTheDocument();
    });
  });
});
