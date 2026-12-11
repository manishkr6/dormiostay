import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  SearchFilterSheet,
  INITIAL_MOBILE_FILTERS,
  MobileFilterState,
} from '../components/search-filter-sheet';

jest.mock('../lib/master-data-api', () => ({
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
      isLoading: false,
      error: null,
    },
    institutions: { data: [], isLoading: false, error: null },
    amenities: {
      data: [{ id: 'am-1', name: 'Wi-Fi', icon: 'wifi' }],
      isLoading: false,
      error: null,
    },
    propertyCategories: { data: [], isLoading: false, error: null },
  }),
}));

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe('SearchFilterSheet Component', () => {
  it('renders filter options when visible is true', async () => {
    await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <SearchFilterSheet
          visible={true}
          onClose={jest.fn()}
          filters={INITIAL_MOBILE_FILTERS}
          onApply={jest.fn()}
          totalCount={6}
        />
      </SafeAreaProvider>,
    );

    expect(screen.getByText('Filter Stays')).toBeTruthy();
    expect(screen.getByText('Sikkim Location / Campus')).toBeTruthy();
    expect(screen.getByText('Tadong')).toBeTruthy();
    expect(screen.getByText('Room Sharing')).toBeTruthy();
    expect(screen.getByText('Max Monthly Rent')).toBeTruthy();
    expect(screen.getByText('Verified stays only (physically checked)')).toBeTruthy();
    expect(screen.getByText(/Show 6 Stays/i)).toBeTruthy();
  });

  it('resets filters when Clear All button is pressed', async () => {
    const onApply = jest.fn();
    const modifiedFilters: MobileFilterState = {
      ...INITIAL_MOBILE_FILTERS,
      locationId: 'loc-1',
      maxBudget: 8000,
    };

    await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <SearchFilterSheet
          visible={true}
          onClose={jest.fn()}
          filters={modifiedFilters}
          onApply={onApply}
        />
      </SafeAreaProvider>,
    );

    const clearBtn = screen.getByRole('button', { name: 'Clear All' });
    fireEvent.press(clearBtn);

    expect(onApply).toHaveBeenCalledWith(INITIAL_MOBILE_FILTERS);
  });

  it('selects area chips and applies filters with updated criteria', async () => {
    const onApply = jest.fn();
    await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <SearchFilterSheet
          visible={true}
          onClose={jest.fn()}
          filters={INITIAL_MOBILE_FILTERS}
          onApply={onApply}
        />
      </SafeAreaProvider>,
    );

    // Tap Tadong chip
    const tadongChip = screen.getByRole('button', { name: 'Tadong' });
    fireEvent.press(tadongChip);

    await waitFor(() => {
      expect(tadongChip.props.accessibilityState).toMatchObject({ selected: true });
    });

    // Tap Single sharing chip
    const singleChip = screen.getByRole('button', { name: 'Single' });
    fireEvent.press(singleChip);

    await waitFor(() => {
      expect(singleChip.props.accessibilityState).toMatchObject({ selected: true });
    });

    // Tap Apply button
    const applyBtn = screen.getByRole('button', { name: /Show \d+ Stays/i });
    fireEvent.press(applyBtn);

    await waitFor(() => {
      expect(onApply).toHaveBeenCalledWith(
        expect.objectContaining({
          locationId: 'loc-1',
          sharing: 'Single',
        }),
      );
    });
  });
});
