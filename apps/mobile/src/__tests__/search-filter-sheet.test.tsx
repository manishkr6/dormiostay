import React, { createRef } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import { render, fireEvent, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { normalizeSearchParams } from '../../../discovery-search';
import { SearchFilterSheet } from '../components/search-filter-sheet';
import { SearchSortSheet } from '../components/search-sort-sheet';

const LOC = '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd';
const INST = 'b138d8f0-e5bc-46a8-a46a-37529daba78d';
const AM = '59daf4c5-643d-482a-93fd-0cd05ea2d17a';
const mockRefetch = jest.fn();
const WIFI = { id: '59daf4c5-643d-482a-93fd-0cd05ea2d17a', name: 'Wi-Fi', icon: 'wifi' };
let mockAmenityRows: { id: string; name: string; icon: string | null }[] = [WIFI];

jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    locations: {
      data: [
        {
          id: '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd',
          name: 'Tadong',
          type: 'neighbourhood',
          parent_id: null,
          latitude: null,
          longitude: null,
          aliases: [],
          display_order: 1,
        },
      ],
      isError: false,
      refetch: mockRefetch,
    },
    institutions: {
      data: [
        {
          id: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
          name: 'Sikkim University',
          location_id: '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd',
          aliases: [],
          latitude: null,
          longitude: null,
        },
      ],
      isError: false,
      refetch: mockRefetch,
    },
    amenities: {
      data: mockAmenityRows,
      isError: false,
      refetch: mockRefetch,
    },
  }),
}));
jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const wrap = (ui: React.ReactElement) => (
  <SafeAreaProvider initialMetrics={safeAreaMetrics}>{ui}</SafeAreaProvider>
);
const EMPTY = normalizeSearchParams({});

describe('SearchFilterSheet', () => {
  it('applies a draft built from real catalog ids and supported filters', async () => {
    const onApply = jest.fn();
    await render(
      wrap(<SearchFilterSheet visible filters={EMPTY} onApply={onApply} onClose={jest.fn()} />),
    );

    expect(screen.getByText('Filters')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Tadong' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Sikkim University' }));
    await fireEvent.press(screen.getByRole('radio', { name: '₹6,000 – ₹8,000' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Double' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Co-ed' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Wi-Fi' }));
    await fireEvent(
      screen.getByRole('switch', { name: 'Verified stays only' }),
      'valueChange',
      true,
    );
    await fireEvent.press(screen.getByRole('radio', { name: 'Price: Low to High' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText('The Verified badge is not an in-person inspection.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Apply Filters' }));

    expect(onApply).toHaveBeenCalledWith(
      normalizeSearchParams({
        location_id: LOC,
        institution_id: INST,
        min_rent: 6000,
        max_rent: 8000,
        sharing_type: 'double',
        gender_policy: 'coed',
        amenities: [AM],
        verified_only: true,
        sort: 'price_asc',
      }),
    );
  });

  it('keeps a rent range from a link that is not one of the presets', async () => {
    const onApply = jest.fn();
    const committed = normalizeSearchParams({ min_rent: 4000, max_rent: 9500 });
    await render(
      wrap(<SearchFilterSheet visible filters={committed} onApply={onApply} onClose={jest.fn()} />),
    );
    expect(screen.getByRole('radio', { name: '₹4,000 – ₹9,500' })).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Under ₹6,000' }));
    expect(screen.getByRole('radio', { name: '₹4,000 – ₹9,500' })).not.toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: '₹4,000 – ₹9,500' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Apply Filters' }));
    expect(onApply).toHaveBeenCalledWith(committed);
  });

  it('clears the filters but keeps the area and sort, while Reset all clears everything', async () => {
    const onApply = jest.fn();
    const place = { location_id: LOC, institution_id: INST, sort: 'recent' } as const;
    const committed = normalizeSearchParams({
      ...place,
      gender_policy: 'girls',
      max_rent: 5999,
      amenities: [AM],
      verified_only: true,
    });
    await render(
      wrap(<SearchFilterSheet visible filters={committed} onApply={onApply} onClose={jest.fn()} />),
    );
    const apply = () => fireEvent.press(screen.getByRole('button', { name: 'Apply Filters' }));
    await fireEvent.press(screen.getByRole('button', { name: /^Clear filters/ }));
    await apply();
    expect(onApply).toHaveBeenLastCalledWith(normalizeSearchParams(place));
    await fireEvent.press(screen.getByRole('button', { name: 'Reset all filters' }));
    await apply();
    expect(onApply).toHaveBeenLastCalledWith(EMPTY);
  });

  it('closes from the backdrop without applying, and offers distance only with a campus', async () => {
    const onClose = jest.fn();
    const onApply = jest.fn();
    await render(
      wrap(<SearchFilterSheet visible filters={EMPTY} onApply={onApply} onClose={onClose} />),
    );
    expect(screen.getByRole('radio', { name: 'Distance (Select Campus First)' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('radio', { name: 'Sikkim University' }));
    expect(
      screen.getByRole('radio', { name: 'Distance (Campus Location Unavailable)' }),
    ).toBeDisabled();
    await fireEvent.press(screen.getByTestId('filters-backdrop', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });

  it('discards the draft on Close and restarts from committed filters', async () => {
    const committed = normalizeSearchParams({ location_id: LOC, max_rent: 5999 });
    const onApply = jest.fn();
    const onClose = jest.fn();
    const view = await render(
      wrap(<SearchFilterSheet visible filters={committed} onApply={onApply} onClose={onClose} />),
    );
    expect(screen.getByRole('radio', { name: 'Tadong' }).props.accessibilityState).toMatchObject({
      checked: true,
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Reset all filters' }));
    expect(
      screen.getByRole('radio', { name: 'All Sikkim' }).props.accessibilityState,
    ).toMatchObject({
      checked: true,
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Close filters' }));
    expect(onClose).toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();

    await view.rerender(
      wrap(
        <SearchFilterSheet
          visible={false}
          filters={committed}
          onApply={onApply}
          onClose={onClose}
        />,
      ),
    );
    await view.rerender(
      wrap(<SearchFilterSheet visible filters={committed} onApply={onApply} onClose={onClose} />),
    );
    expect(screen.getByRole('radio', { name: 'Tadong' }).props.accessibilityState).toMatchObject({
      checked: true,
    });
    expect(screen.getByRole('radio', { name: 'Under ₹6,000' })).toBeChecked();
  });

  it('offers Boys, Girls and Co-ed only; no Co-living option exists', async () => {
    await render(
      wrap(<SearchFilterSheet visible filters={EMPTY} onApply={jest.fn()} onClose={jest.fn()} />),
    );
    expect(screen.getByRole('radio', { name: 'Boys' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Girls' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Co-ed' })).toBeTruthy();
    expect(screen.queryByText(/co-living/i)).toBeNull();
  });
});

describe('SearchSortSheet', () => {
  it('disables distance until a campus is selected', async () => {
    const onSelect = jest.fn();
    await render(
      wrap(
        <SearchSortSheet
          visible
          value="relevance"
          hasInstitution={false}
          onSelect={onSelect}
          onClose={jest.fn()}
        />,
      ),
    );
    const distance = screen.getByRole('radio', { name: 'Distance (Select Campus First)' });
    expect(distance.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(distance);
    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen.getByRole('radio', { name: 'Most Relevant' }).props.accessibilityState,
    ).toMatchObject({
      checked: true,
    });
    await fireEvent.press(screen.getByRole('radio', { name: 'Price: Low to High' }));
    expect(onSelect).toHaveBeenCalledWith('price_asc');
  });

  it('keeps distance disabled for a campus without public coordinates', async () => {
    const onSelect = jest.fn();
    await render(
      wrap(
        <SearchSortSheet
          visible
          value="relevance"
          hasInstitution
          campusHasCoordinates={false}
          onSelect={onSelect}
          onClose={jest.fn()}
        />,
      ),
    );
    const distance = screen.getByRole('radio', { name: 'Distance (Campus Location Unavailable)' });
    expect(distance.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(distance);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('enables distance with a campus', async () => {
    const onSelect = jest.fn();
    await render(
      wrap(
        <SearchSortSheet
          visible
          value="relevance"
          hasInstitution
          onSelect={onSelect}
          onClose={jest.fn()}
        />,
      ),
    );
    await fireEvent.press(screen.getByRole('radio', { name: 'Distance (Nearest to Campus)' }));
    expect(onSelect).toHaveBeenCalledWith('distance');
  });

  describe('20-amenity limit', () => {
    const amenityId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const rows = Array.from({ length: 22 }, (_, i) => ({
      id: amenityId(i + 1),
      name: `Amenity ${i + 1}`,
      icon: null,
    }));
    beforeEach(() => {
      mockAmenityRows = rows;
    });
    afterEach(() => {
      mockAmenityRows = [WIFI];
    });

    it('blocks a 21st amenity, keeps all removable and applies exactly the selection', async () => {
      const onApply = jest.fn();
      await render(
        wrap(<SearchFilterSheet visible filters={EMPTY} onApply={onApply} onClose={jest.fn()} />),
      );
      for (let i = 1; i <= 19; i += 1)
        await fireEvent.press(screen.getByRole('checkbox', { name: `Amenity ${i}` }));
      expect(screen.queryByText(/is the limit/)).toBeNull();
      // The 20th is still allowed.
      await fireEvent.press(screen.getByRole('checkbox', { name: 'Amenity 20' }));
      expect(screen.getByRole('checkbox', { name: 'Amenity 20' })).toBeChecked();
      expect(
        screen.getByText('20 amenities is the limit. Remove one to choose another.'),
      ).toBeTruthy();
      // The 21st is disabled and pressing it changes nothing.
      const blocked = screen.getByRole('checkbox', { name: 'Amenity 21' });
      expect(blocked).toBeDisabled();
      expect(blocked).not.toBeChecked();
      await fireEvent.press(blocked);
      expect(screen.getByRole('checkbox', { name: 'Amenity 21' })).not.toBeChecked();
      // Selected ones stay enabled and removable.
      for (let i = 1; i <= 20; i += 1)
        expect(screen.getByRole('checkbox', { name: `Amenity ${i}` })).toBeEnabled();
      await fireEvent.press(screen.getByRole('checkbox', { name: 'Amenity 3' }));
      expect(screen.getByRole('checkbox', { name: 'Amenity 3' })).not.toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Amenity 21' })).toBeEnabled();
      await fireEvent.press(screen.getByRole('checkbox', { name: 'Amenity 21' }));
      expect(screen.getByRole('checkbox', { name: 'Amenity 21' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Amenity 22' })).toBeDisabled();

      await fireEvent.press(screen.getByRole('button', { name: 'Apply Filters' }));
      const applied = onApply.mock.calls[0]![0].amenities as string[];
      const expected = [1, 2, ...Array.from({ length: 17 }, (_, i) => i + 4), 21].map(amenityId);
      expect(applied).toEqual(expected);
      expect(applied).toHaveLength(20);
    });

    it('keeps a committed 20-amenity selection intact and removable', async () => {
      const committed = normalizeSearchParams({
        amenities: rows.slice(0, 20).map((r) => r.id),
      });
      const onApply = jest.fn();
      await render(
        wrap(
          <SearchFilterSheet visible filters={committed} onApply={onApply} onClose={jest.fn()} />,
        ),
      );
      expect(screen.getByRole('checkbox', { name: 'Amenity 22' })).toBeDisabled();
      await fireEvent.press(screen.getByRole('button', { name: 'Apply Filters' }));
      expect(onApply.mock.calls[0]![0].amenities).toEqual(committed.amenities);
    });
  });

  describe('focus restoration', () => {
    let focusSpy: jest.SpyInstance;
    let handleSpy: jest.SpyInstance;
    const handles = new Map<unknown, number>();
    beforeEach(() => {
      focusSpy = jest
        .spyOn(AccessibilityInfo, 'setAccessibilityFocus')
        .mockImplementation(() => {});
      // The test renderer has no native tags; give each mounted host instance a stable one.
      handleSpy = jest
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        .spyOn(require('react-native') as typeof import('react-native'), 'findNodeHandle')
        .mockImplementation((node) => {
          if (!node) return null;
          if (!handles.has(node)) handles.set(node, 100 + handles.size);
          return handles.get(node)!;
        });
    });
    afterEach(() => {
      focusSpy.mockRestore();
      handleSpy.mockRestore();
      handles.clear();
    });

    function Harness({
      open,
      kind,
      trigger,
    }: {
      open: boolean;
      kind: 'filter' | 'sort';
      trigger: React.RefObject<View | null>;
    }) {
      return wrap(
        <View>
          <View ref={trigger} accessible accessibilityLabel="Trigger">
            <Text>Trigger</Text>
          </View>
          {kind === 'filter' ? (
            <SearchFilterSheet
              visible={open}
              filters={EMPTY}
              returnFocus={trigger}
              onApply={jest.fn()}
              onClose={jest.fn()}
            />
          ) : (
            <SearchSortSheet
              visible={open}
              value="relevance"
              hasInstitution={false}
              returnFocus={trigger}
              onSelect={jest.fn()}
              onClose={jest.fn()}
            />
          )}
        </View>,
      );
    }

    it.each(['filter', 'sort'] as const)(
      'returns focus to the %s trigger when the sheet closes',
      async (kind) => {
        const trigger = createRef<View>();
        const view = await render(<Harness open kind={kind} trigger={trigger} />);
        focusSpy.mockClear();
        await view.rerender(<Harness open={false} kind={kind} trigger={trigger} />);
        expect(trigger.current).not.toBeNull();
        expect(focusSpy).toHaveBeenCalledTimes(1);
        expect(focusSpy).toHaveBeenCalledWith(handles.get(trigger.current));
      },
    );

    it('does not restore focus to a trigger that has unmounted', async () => {
      const trigger = createRef<View>();
      const view = await render(
        wrap(
          <SearchFilterSheet
            visible
            filters={EMPTY}
            returnFocus={trigger}
            onApply={jest.fn()}
            onClose={jest.fn()}
          />,
        ),
      );
      focusSpy.mockClear();
      await view.rerender(
        wrap(
          <SearchFilterSheet
            visible={false}
            filters={EMPTY}
            returnFocus={trigger}
            onApply={jest.fn()}
            onClose={jest.fn()}
          />,
        ),
      );
      expect(focusSpy).not.toHaveBeenCalled();
    });
  });
});
