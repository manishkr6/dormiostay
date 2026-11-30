import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { PublicSiteHeader } from './PublicSiteHeader';

describe('PublicSiteHeader', () => {
  it('renders brand logo and primary navigation links', () => {
    render(<PublicSiteHeader />);
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'DormioStay Homepage' })).toBeInTheDocument();
    expect(screen.getByText('DormioStay')).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(nav).toHaveTextContent('Explore PGs');
    expect(nav).toHaveTextContent('Locations');
    expect(nav).toHaveTextContent('How it works');
    expect(nav).toHaveTextContent('For Owners');
  });

  it('triggers onOpenAuth when desktop login or list stay buttons are clicked', async () => {
    const user = userEvent.setup();
    const handleAuth = vi.fn();
    render(<PublicSiteHeader onOpenAuth={handleAuth} />);

    await user.click(screen.getByRole('button', { name: 'Log in to DormioStay account' }));
    expect(handleAuth).toHaveBeenCalledWith('login');

    await user.click(
      screen.getByRole('button', { name: 'Sign up for DormioStay or list your PG property' }),
    );
    expect(handleAuth).toHaveBeenCalledWith('signup');
  });

  it('opens mobile navigation drawer when hamburger button is clicked', async () => {
    const user = userEvent.setup();
    render(<PublicSiteHeader />);

    const menuButton = screen.getByRole('button', { name: 'Open mobile navigation menu' });
    expect(menuButton).toBeInTheDocument();

    await user.click(menuButton);
    expect(screen.getByRole('dialog', { name: 'DormioStay Navigation' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Student & Host Login' })).toBeInTheDocument();
  });
});
