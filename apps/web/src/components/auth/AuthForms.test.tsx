import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { LoginForm } from './LoginForm';
import { SignupForm } from './SignupForm';
import { VerifyEmailView } from './VerifyEmailView';
import { ForgotPasswordForm } from './ForgotPasswordForm';
import { ResetPasswordForm } from './ResetPasswordForm';

describe('Auth Forms', () => {
  describe('LoginForm', () => {
    it('validates email and password inputs before submission', async () => {
      const user = userEvent.setup();
      const handleSuccess = vi.fn();

      render(<LoginForm onSuccess={handleSuccess} />);

      await user.click(screen.getByRole('button', { name: 'Sign in to DormioStay' }));

      expect(screen.getByText('Please enter your email address')).toBeInTheDocument();
      expect(screen.getByText('Please enter your password')).toBeInTheDocument();
      expect(handleSuccess).not.toHaveBeenCalled();
    });

    it('submits valid credentials and triggers success callback', async () => {
      const user = userEvent.setup();
      const handleSuccess = vi.fn();

      render(<LoginForm onSuccess={handleSuccess} />);

      await user.type(screen.getByLabelText('Email address'), 'student@icfai.edu.in');
      await user.type(screen.getByLabelText('Password'), 'secret123');
      await user.click(screen.getByRole('button', { name: 'Sign in to DormioStay' }));

      await waitFor(() => {
        expect(handleSuccess).toHaveBeenCalledWith('student@icfai.edu.in');
      });
    });
  });

  describe('SignupForm', () => {
    it('allows toggling between student and property owner roles', async () => {
      const user = userEvent.setup();
      render(<SignupForm />);

      expect(screen.getByText('Create Student Account')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Property Owner' }));
      expect(screen.getByText('Create Owner Account')).toBeInTheDocument();
    });

    it('validates password match and terms acceptance', async () => {
      const user = userEvent.setup();
      render(<SignupForm />);

      await user.type(screen.getByLabelText('Full Name'), 'Rohit Gurung');
      await user.type(screen.getByLabelText('Email address'), 'rohit@icfai.edu.in');
      await user.type(screen.getByLabelText('Mobile Phone'), '9800012345');
      await user.type(screen.getByLabelText('Password'), 'password123');
      await user.type(screen.getByLabelText('Confirm Password'), 'mismatch999');

      await user.click(screen.getByRole('button', { name: 'Create Student Account' }));

      expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
      expect(screen.getByText('You must agree to the Terms of Service')).toBeInTheDocument();
    });
  });

  describe('VerifyEmailView', () => {
    it('renders email target and verifies via simulated verification link', async () => {
      const user = userEvent.setup();
      const handleVerified = vi.fn();

      render(<VerifyEmailView email="test@icfai.edu.in" onVerified={handleVerified} />);

      expect(screen.getByText('Check your email')).toBeInTheDocument();
      expect(screen.getByText('test@icfai.edu.in')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Simulate clicking verification link' }));

      await waitFor(() => {
        expect(handleVerified).toHaveBeenCalled();
      });
    });
  });

  describe('ForgotPasswordForm and ResetPasswordForm', () => {
    it('submits forgot password request with valid email', async () => {
      const user = userEvent.setup();
      const handleForgot = vi.fn();

      render(<ForgotPasswordForm onSubmitSuccess={handleForgot} />);
      await user.type(screen.getByLabelText('Account Email'), 'student@icfai.edu.in');
      await user.click(screen.getByRole('button', { name: 'Send Reset Instructions' }));

      await waitFor(() => {
        expect(handleForgot).toHaveBeenCalledWith('student@icfai.edu.in');
      });
    });

    it('validates passwords and submits reset form', async () => {
      const user = userEvent.setup();
      const handleReset = vi.fn();

      render(<ResetPasswordForm onSuccess={handleReset} />);
      await user.type(screen.getByLabelText('New Password'), 'newpassword123');
      await user.type(screen.getByLabelText('Confirm New Password'), 'newpassword123');
      await user.click(screen.getByRole('button', { name: 'Update Password' }));

      await waitFor(() => {
        expect(handleReset).toHaveBeenCalled();
      });
    });
  });
});
