import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { SearchBar } from './SearchBar';
import { INITIAL_FILTERS } from './filter-types';

vi.mock('../../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    locations: {
      data: [
        {
          id: 'loc-1',
          name: 'Tadong',
          type: 'neighbourhood',
          parent_id: null,
          latitude: null,
          longitude: null,
          aliases: [],
          display_order: 1,
        },
      ],
    },
    institutions: { data: [] },
    amenities: { data: [{ id: 'am-1', name: 'Wi-Fi', icon: 'wifi' }] },
    categories: { data: [{ id: 'cat-1', name: 'Boys PG' }] },
  }),
}));

describe('SearchBar', () => {
  it('renders location, room sharing, and budget selectors', () => {
    render(<SearchBar filters={INITIAL_FILTERS} onFilterChange={vi.fn()} />);

    expect(
      screen.getByLabelText('Filter by Sikkim location or campus proximity'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by room sharing capacity')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by maximum monthly rent budget')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open filter options' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search student stays' })).toBeInTheDocument();
  });

  it('calls onFilterChange when location is changed', async () => {
    const user = userEvent.setup();
    const handleFilterChange = vi.fn();

    render(<SearchBar filters={INITIAL_FILTERS} onFilterChange={handleFilterChange} />);

    const areaSelect = screen.getByLabelText('Filter by Sikkim location or campus proximity');
    await user.selectOptions(areaSelect, 'loc-1');

    expect(handleFilterChange).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: 'loc-1' }),
    );
  });

  it('displays active filter chips and allows removing them', async () => {
    const user = userEvent.setup();
    const handleFilterChange = vi.fn();

    const activeFilters = {
      ...INITIAL_FILTERS,
      locationId: 'loc-1',
      maxBudget: 8000,
    };

    render(<SearchBar filters={activeFilters} onFilterChange={handleFilterChange} />);

    expect(screen.getByText('Area: Tadong')).toBeInTheDocument();
    expect(screen.getByText('Max: ₹8,000')).toBeInTheDocument();

    const removeBtn = screen.getByRole('button', { name: 'Remove filter Area: Tadong' });
    await user.click(removeBtn);

    expect(handleFilterChange).toHaveBeenCalledWith(expect.objectContaining({ locationId: null }));
  });
});
