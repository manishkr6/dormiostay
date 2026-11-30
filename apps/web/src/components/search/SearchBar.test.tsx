import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { SearchBar } from './SearchBar';
import { INITIAL_FILTERS } from './filter-types';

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
    await user.selectOptions(areaSelect, 'Tadong');

    expect(handleFilterChange).toHaveBeenCalledWith(expect.objectContaining({ area: 'Tadong' }));
  });

  it('displays active filter chips and allows removing them', async () => {
    const user = userEvent.setup();
    const handleFilterChange = vi.fn();

    const activeFilters = {
      ...INITIAL_FILTERS,
      area: 'Tadong',
      maxBudget: 8000,
    };

    render(<SearchBar filters={activeFilters} onFilterChange={handleFilterChange} />);

    expect(screen.getByText('Area: Tadong')).toBeInTheDocument();
    expect(screen.getByText('Max: ₹8,000')).toBeInTheDocument();

    const removeBtn = screen.getByRole('button', { name: 'Remove filter Area: Tadong' });
    await user.click(removeBtn);

    expect(handleFilterChange).toHaveBeenCalledWith(expect.objectContaining({ area: 'All Areas' }));
  });
});
