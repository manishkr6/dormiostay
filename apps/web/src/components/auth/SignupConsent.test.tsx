import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../../../legal-content';
import { clearCsrfToken } from '../../lib/api-client';
import { SignupForm } from './SignupForm';

const TERMS = /I agree to the Terms of Use/;
const PRIVACY = /I agree to the Privacy Policy/;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const created = {
  id: '9a5acc0c-7c13-45ac-b35b-08b9c2f93735',
  email: 'pema@icfai.edu.in',
  role: 'tenant',
  status: 'active',
  email_verified: false,
  created_at: '2026-12-23T00:00:00Z',
};

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Full name'), 'Pema Sherpa');
  await user.type(screen.getByLabelText('Email address'), 'pema@icfai.edu.in');
  await user.type(screen.getByLabelText('Password'), 'mountain-lamp-42');
  await user.type(screen.getByLabelText('Confirm password'), 'mountain-lamp-42');
}
const submit = () => screen.getByRole('button', { name: 'Create account' });

describe('signup consent (T-44)', () => {
  beforeEach(() => clearCsrfToken());
  afterEach(() => vi.restoreAllMocks());

  it('shows two separate unticked boxes whose links open in a new tab', async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    for (const [name, title, path] of [
      [TERMS, 'Terms of Use', '/terms'],
      [PRIVACY, 'Privacy Policy', '/privacy'],
    ] as const) {
      const box = screen.getByRole('checkbox', { name });
      expect(box).not.toBeChecked();
      expect(box).toBeRequired();
      const link = screen.getByRole('link', { name: `${title} (opens in a new tab)` });
      expect(link).toHaveAttribute('href', path);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    await user.click(screen.getByRole('checkbox', { name: TERMS }));
    expect(screen.getByRole('checkbox', { name: TERMS })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: PRIVACY })).not.toBeChecked();
  });

  it.each([
    ['Terms of Use', PRIVACY, TERMS],
    ['Privacy Policy', TERMS, PRIVACY],
  ])('sends nothing until the %s box is ticked', async (title, ticked, missing) => {
    const user = userEvent.setup();
    const request = vi.fn();
    render(<SignupForm submitRequest={request} />);
    await fill(user);
    await user.click(screen.getByRole('checkbox', { name: ticked }));
    await user.click(submit());

    const message = await screen.findByText(`You must agree to the ${title}`);
    const box = screen.getByRole('checkbox', { name: missing });
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(box).toHaveAttribute('aria-describedby', message.id);
    expect(message).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('checkbox', { name: ticked })).not.toHaveAttribute('aria-invalid');
    expect(request).not.toHaveBeenCalled();
  });

  it('sends both exact versions and no client time', async () => {
    const user = userEvent.setup();
    const onSuccess = vi.fn();
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ token: 'anon.csrf.token' }))
      .mockResolvedValueOnce(json(created, 201));
    render(<SignupForm onSuccess={onSuccess} />);
    await fill(user);
    await user.click(screen.getByRole('checkbox', { name: TERMS }));
    await user.click(screen.getByRole('checkbox', { name: PRIVACY }));
    await user.click(submit());

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[1]![1]!.body as string)).toEqual({
      role: 'tenant',
      full_name: 'Pema Sherpa',
      email: 'pema@icfai.edu.in',
      password: 'mountain-lamp-42',
      terms_version: TERMS_VERSION,
      privacy_version: PRIVACY_VERSION,
    });
  });

  it('asks for a new review when the server has newer policies', async () => {
    const user = userEvent.setup();
    const onSuccess = vi.fn();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ token: 'anon.csrf.token' }))
      .mockResolvedValueOnce(
        json({ error: { code: 'POLICY_VERSION_OUTDATED', message: 'raw', fields: {} } }, 409),
      );
    render(<SignupForm onSuccess={onSuccess} />);
    await fill(user);
    await user.click(screen.getByRole('checkbox', { name: TERMS }));
    await user.click(screen.getByRole('checkbox', { name: PRIVACY }));
    await user.click(submit());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Our Terms of Use or Privacy Policy has changed. Reload this page, review the updated policies and try again.',
    );
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked();
    expect(screen.getByLabelText('Full name')).toHaveValue('Pema Sherpa');
    expect(submit()).toBeEnabled();
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
