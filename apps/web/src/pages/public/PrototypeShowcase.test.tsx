import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, it, expect, vi } from 'vitest';
import { PrototypeShowcase } from './PrototypeShowcase';
import { Providers } from '../../app/providers';

const catalog = vi.hoisted(() => ({ southName: 'College Town' }));

vi.mock('../../fixtures/mock-listings', async (importOriginal) => {
  const data = await importOriginal<typeof import('../../fixtures/mock-listings')>();
  return {
    ...data,
    MOCK_LISTINGS: data.MOCK_LISTINGS.map((listing) =>
      listing.id === 'prop-pg-006'
        ? { ...listing, categoryId: '59daf4c5-643d-482a-93fd-0cd05ea2d17a' }
        : listing,
    ),
  };
});
vi.mock('../../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    locations: {
      data: [
        { id: 'north', name: 'North District', parent_id: null, type: 'district' },
        { id: 'south', name: 'South District', parent_id: null, type: 'district' },
        {
          id: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
          name: 'College Town',
          parent_id: 'north',
          type: 'city',
        },
        {
          id: '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd',
          name: catalog.southName,
          parent_id: 'south',
          type: 'city',
        },
      ],
    },
    institutions: { data: [] },
    amenities: { data: [] },
    categories: {
      data: [
        { id: '59daf4c5-643d-482a-93fd-0cd05ea2d17a', name: 'Student Studios' },
        { id: 'b642c8e1-b894-45d2-9744-906c1142cc53', name: 'New Dorms' },
        { id: '2cc82ad7-5c10-4703-8ede-3d2ac1ced42a', name: 'Boys PG' },
      ],
    },
  }),
}));

function prototypeTree() {
  return (
    <Providers>
      <MemoryRouter initialEntries={['/prototype']}>
        <PrototypeShowcase />
      </MemoryRouter>
    </Providers>
  );
}

function renderPrototype() {
  return render(prototypeTree());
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
    const page = renderPrototype();

    const areaSelect = screen.getByLabelText('Filter by Sikkim location or campus proximity');
    await user.selectOptions(
      areaSelect,
      screen.getByRole('option', { name: 'College Town · North District' }),
    );
    expect(
      screen.getByRole('heading', { level: 4, name: 'Pine Ridge Student Residency' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 4, name: 'Majhitar Riverside Student Hostel' }),
    ).not.toBeInTheDocument();
    await user.selectOptions(
      areaSelect,
      screen.getByRole('option', { name: 'College Town · South District' }),
    );
    expect(areaSelect).toHaveValue('6b34e2c7-ea08-4b8b-9c09-8086cfea4edd');

    try {
      catalog.southName = 'Renamed campus';
      page.rerender(prototypeTree());
      expect(areaSelect).toHaveDisplayValue('Renamed campus');
      expect(areaSelect).toHaveValue('6b34e2c7-ea08-4b8b-9c09-8086cfea4edd');
      expect(
        screen.getByRole('heading', { level: 4, name: 'Majhitar Riverside Student Hostel' }),
      ).toBeInTheDocument();
    } finally {
      catalog.southName = 'College Town';
    }

    // Only Majhitar Riverside Student Hostel should match in the listings grid
    expect(screen.getByText('Majhitar Riverside Student Hostel')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 4, name: 'Pine Ridge Student Residency' }),
    ).not.toBeInTheDocument();
  });

  it('matches arbitrary catalog categories and clears a genuine empty result', async () => {
    const user = userEvent.setup();
    renderPrototype();
    await user.click(screen.getByRole('button', { name: /Boys PG.*student room/i }));
    expect(
      screen.getByRole('heading', { level: 4, name: 'Kanchenjunga Heights Boys PG' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Student Studios/ }));
    expect(
      screen.getByRole('heading', { level: 4, name: 'Majhitar Riverside Student Hostel' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 4, name: 'Pine Ridge Student Residency' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /New Dorms/ }));
    expect(screen.getByText('No accommodations found matching filters')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset all filters' }));
    expect(
      screen.getByRole('heading', { level: 4, name: 'Pine Ridge Student Residency' }),
    ).toBeInTheDocument();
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
