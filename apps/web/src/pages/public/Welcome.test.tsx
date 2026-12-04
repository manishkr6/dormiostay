import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import { describe, it, expect, beforeEach } from 'vitest';
import { Welcome } from './Welcome';

function renderWelcome() {
  return render(
    <MemoryRouter initialEntries={['/welcome']}>
      <Routes>
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/signup" element={<div>Signup Page</div>} />
        <Route path="/login" element={<div>Login Page</div>} />
        <Route path="/" element={<div>Home Page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Welcome Component (Web)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders branding emblem, wordmark, and tagline', () => {
    renderWelcome();

    expect(screen.getByAltText('DormioStay Logo')).toBeInTheDocument();
    expect(screen.getByText('Dormio')).toBeInTheDocument();
    expect(screen.getByText('Stay')).toBeInTheDocument();
    expect(screen.getByText('PGs • Hostels • Co-living')).toBeInTheDocument();
  });

  it('renders headline, smile underline, and supporting copy', () => {
    renderWelcome();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Find your/i);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/perfect/i);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/stay\./i);
    expect(
      screen.getByText('Discover verified PGs, hostels and student stays near your campus.'),
    ).toBeInTheDocument();
  });

  it('renders scenic hero artwork with proper alt text', () => {
    renderWelcome();

    expect(
      screen.getByAltText('Scenic Sikkim Himalayan student accommodation terrace in Gangtok'),
    ).toBeInTheDocument();
  });

  it('navigates to auth on Get Started button click', async () => {
    const user = userEvent.setup();
    renderWelcome();

    const getStartedBtns = screen.getAllByRole('button', { name: /Get Started/i });
    expect(getStartedBtns.length).toBeGreaterThan(0);
    const primaryBtn = getStartedBtns[0];
    expect(primaryBtn).toBeDefined();
    if (primaryBtn) {
      await user.click(primaryBtn);
    }

    expect(screen.getByText('Signup Page')).toBeInTheDocument();
  });

  it('stores welcome seen flag and navigates to home on Explore Stays click', async () => {
    const user = userEvent.setup();
    renderWelcome();

    const exploreBtns = screen.getAllByRole('button', { name: /Explore Stays/i });
    expect(exploreBtns.length).toBeGreaterThan(0);
    const exploreBtn = exploreBtns[0];
    expect(exploreBtn).toBeDefined();
    if (exploreBtn) {
      await user.click(exploreBtn);
    }

    expect(localStorage.getItem('dormiostay_welcome_seen')).toBe('true');
    expect(screen.getByText('Home Page')).toBeInTheDocument();
  });

  it('navigates to auth on Sign In link click', async () => {
    const user = userEvent.setup();
    renderWelcome();

    const signInBtns = screen.getAllByRole('button', {
      name: /Already have an account\? Sign In/i,
    });
    expect(signInBtns.length).toBeGreaterThan(0);
    const signInBtn = signInBtns[0];
    expect(signInBtn).toBeDefined();
    if (signInBtn) {
      await user.click(signInBtn);
    }

    expect(screen.getByText('Login Page')).toBeInTheDocument();
  });
});
