import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, it, expect } from 'vitest';
import { PrototypeShowcase } from './PrototypeShowcase';
import { Providers } from '../../app/providers';

function renderPrototype() {
  return render(
    <Providers>
      <MemoryRouter initialEntries={['/prototype']}>
        <PrototypeShowcase />
      </MemoryRouter>
    </Providers>,
  );
}

describe('PrototypeShowcase', () => {
  it('renders Public Navigation, Hero, Search Bar, and Listings Grid', () => {
    renderPrototype();

    // Surface A: Navigation
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument();

    // Surface B: Hero with Himalayan photography & approved headline
    expect(
      screen.getByRole('heading', { level: 1, name: /Find a place that/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Prototype Demonstration')).toBeInTheDocument();

    // Surface B2: Featured Residences Section
    expect(
      screen.getByRole('heading', { level: 2, name: 'Featured Residences' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Sponsored promotional listing')).toBeInTheDocument();

    // Surface D: Search
    expect(
      screen.getByLabelText('Filter by Sikkim location or campus proximity'),
    ).toBeInTheDocument();

    // Surface C: Property cards
    expect(
      screen.getByRole('heading', { level: 4, name: 'Pine Ridge Student Residency' }),
    ).toBeInTheDocument();

    // Surface E: Auth preview section
    expect(
      screen.getByRole('heading', { level: 2, name: 'Authentication & Onboarding Experience' }),
    ).toBeInTheDocument();
  });

  it('filters listings dynamically when selecting an area', async () => {
    const user = userEvent.setup();
    renderPrototype();

    const areaSelect = screen.getByLabelText('Filter by Sikkim location or campus proximity');
    await user.selectOptions(areaSelect, 'Majhitar');

    // Only Majhitar Riverside Student Hostel should match in the listings grid
    expect(screen.getByText('Majhitar Riverside Student Hostel')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 4, name: 'Pine Ridge Student Residency' }),
    ).not.toBeInTheDocument();
  });

  it('toggles skeleton loading state when switch is activated', async () => {
    const user = userEvent.setup();
    renderPrototype();

    const skeletonSwitch = screen.getByRole('switch', { name: 'Show Skeletons' });
    await user.click(skeletonSwitch);

    expect(screen.getAllByRole('status', { name: 'Loading property photo' })).toHaveLength(6);
  });

  it('displays empty state when simulated and allows resetting', async () => {
    const user = userEvent.setup();
    renderPrototype();

    await user.click(screen.getByRole('button', { name: 'Simulate 0 Results' }));

    expect(screen.getByText('No accommodations found matching filters')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset all filters' }));

    expect(
      screen.getByRole('heading', { level: 4, name: 'Pine Ridge Student Residency' }),
    ).toBeInTheDocument();
  });

  it('opens and closes authentication modal', async () => {
    const user = userEvent.setup();
    renderPrototype();

    await user.click(screen.getByRole('button', { name: 'Test Auth Dialog' }));

    const dialog = screen.getByRole('dialog', { name: 'DormioStay Authentication' });
    expect(dialog).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Close authentication preview' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
