// Wraps components as on a device, where NativeWind drops a style given as a function.
import 'react-native-css-interop/dist/runtime/components';
import { act, fireEvent, render, within } from '@testing-library/react-native';
import { setStatusBarStyle } from 'expo-status-bar';
import {
  Car,
  Cctv,
  Droplets,
  LampDesk,
  Sparkles,
  Utensils,
  WashingMachine,
  Wifi,
  Zap,
} from 'lucide-react-native';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import TenantSavedScreen from '../../app/tenant/saved';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import type { SavedPropertyEntry } from '../../../saved-properties';
import { savedAmenityIcon } from '../components/saved/saved-stay-card';
import { useOptionalAuth } from '../providers/auth-context';
import { useSavedProperties } from '../providers/saved-properties-context';
import { tokens as t } from '../theme';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('expo-status-bar', () => ({ setStatusBarStyle: jest.fn() }));
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(effect, [effect]);
  },
}));
jest.mock('expo-image', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { Image: View };
});
jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));
jest.mock('../components/bottom-tab-bar', () => ({ BottomTabBar: () => null }));
jest.mock('../providers/auth-context', () => ({ useOptionalAuth: jest.fn(), useAuth: jest.fn() }));
jest.mock('../providers/session-context', () => ({
  useSession: () => ({ setIntendedDestination: jest.fn() }),
}));
jest.mock('../providers/saved-properties-context', () => ({ useSavedProperties: jest.fn() }));

const dimensions = jest.mocked(useWindowDimensions);
const saved = jest.mocked(useSavedProperties);
const toggle = jest.fn();
const refetch = jest.fn();

const NAMES = ['CCTV', 'Geyser', 'Meals', 'Laundry', 'Power backup'];
function stay(over: Partial<PublicPropertySearchItem> & { id: string }): SavedPropertyEntry {
  const property = {
    name: `Stay ${over.id}`,
    slug: `stay-${over.id}`,
    category_id: 'c',
    category_name: 'PG',
    gender_policy: 'coed',
    verification_status: 'unverified',
    published_at: null,
    updated_at: '2026-12-01T00:00:00Z',
    last_availability_update_at: null,
    starting_monthly_rent: 5000,
    matching_available_beds: null,
    total_available_beds: 6,
    sharing_types: ['single'],
    location: { public_address_text: 'Lower Sichey, Gangtok' },
    cover_image: { url: 'https://photos.dormiostay.test/a.jpg', alt_text: '' },
    amenities: [],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
    ...over,
  } as unknown as PublicPropertySearchItem;
  return { property_id: over.id, saved_at: '2026-12-01T00:00:00Z', available: true, property };
}
const TADONG = stay({
  id: 'a',
  name: 'Tadong Summit Boys Residency',
  gender_policy: 'boys',
  verification_status: 'verified',
  starting_monthly_rent: 6800,
  total_available_beds: 2,
  sharing_types: ['single', 'double'],
  amenities: NAMES.map((name) => ({ id: name, name, icon: null })),
});
const SICHEY = stay({ id: 'b', starting_monthly_rent: 4800 });
const GIRLS = stay({
  id: 'c',
  gender_policy: 'girls',
  starting_monthly_rent: null,
  total_available_beds: 0,
  cover_image: null,
});
const GONE: SavedPropertyEntry = {
  property_id: 'gone',
  saved_at: '2026-12-01T00:00:00Z',
  available: false,
  property: null,
};

function context(items: SavedPropertyEntry[] | null, list: object = {}, over: object = {}) {
  saved.mockReturnValue({
    mode: 'tenant',
    ready: true,
    isSaved: () => true,
    isPending: () => false,
    toggle,
    remove: jest.fn(),
    list: {
      status: 'success',
      data: items ? { items, total: items.length, limit: 150 } : undefined,
      isFetching: false,
      refreshError: null,
      refetch,
      ...list,
    },
    ...over,
  } as never);
}
const show = () =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 40, left: 0, right: 0, bottom: 34 },
      }}
    >
      <TenantSavedScreen />
    </SafeAreaProvider>,
  );
type View = Awaited<ReturnType<typeof show>>;
const flat = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;
const titles = (view: View) =>
  view
    .getAllByTestId(/^saved-(stay-card|unavailable-entry)$/)
    .map((card) =>
      within(card).queryByText(/^(Stay|Tadong)/)
        ? within(card).getByText(/^(Stay|Tadong)/).props.children
        : 'gone',
    );
const ROW = { flexDirection: 'row', alignItems: 'center' };

beforeEach(() => {
  jest.clearAllMocks();
  dimensions.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
  jest.mocked(useOptionalAuth).mockReturnValue({
    status: 'authenticated',
    user: { role: 'tenant', email_verified: true },
  } as never);
});

describe('Tenant Saved screen', () => {
  it('shows a full-width photo card with everything the listing says', async () => {
    context([TADONG, SICHEY, GIRLS]);
    const view = await show();
    const [first, second, third] = view.getAllByTestId('saved-stay-card');
    const a = within(first!);
    expect(flat(first!)).toMatchObject({ backgroundColor: t.colors.surface, borderWidth: 1 });
    expect(flat(first!).elevation).toBeGreaterThan(0);

    const open = a.getByLabelText(/^Tadong Summit Boys Residency\. /);
    // The photo is above the details, not beside them.
    expect(flat(open).flexDirection).toBeUndefined();
    expect(flat(a.getByTestId('saved-stay-frame'))).toMatchObject({
      width: '100%',
      aspectRatio: 1.6,
      overflow: 'hidden',
    });
    expect(flat(a.getByTestId('saved-stay-badges'))).toMatchObject({ ...ROW, flexWrap: 'wrap' });
    expect(a.getByText(/^Updated /)).toBeTruthy();
    expect(a.getByText('/month')).toBeTruthy();
    for (const part of [
      'Lower Sichey, Gangtok',
      'Verified',
      'Boys stay',
      'From 6800 rupees per month',
      '2 beds left',
      `Amenities: ${NAMES.join(', ')}`,
      'Updated ',
    ])
      expect(open.props.accessibilityLabel).toContain(part);
    expect(a.getByTestId('saved-stay-photo').props.source).toEqual({
      uri: 'https://photos.dormiostay.test/a.jpg',
    });
    for (const text of ['Boys', 'Verified', 'Lower Sichey, Gangtok', '2 beds left'])
      expect(a.getByText(text)).toBeTruthy();
    expect(a.getByText(/₹6,800/)).toBeTruthy();
    expect(a.getByText('From ')).toBeTruthy();
    expect(flat(a.getByTestId('saved-beds'))).toMatchObject({
      ...ROW,
      backgroundColor: t.colors.verifiedBg,
      borderWidth: 1,
    });

    // One kind of room is a price, not a starting price.
    expect(within(second!).queryByText('From ')).toBeNull();
    expect(within(second!).queryByText('Verified')).toBeNull();
    expect(within(third!).getByText('Rent on request')).toBeTruthy();
    expect(within(third!).getByText('Currently full')).toBeTruthy();
    expect(within(third!).queryByTestId('saved-stay-photo')).toBeNull();

    await fireEvent.press(open);
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('/properties/stay-a'));
  });

  it('unsaves through the existing handler from a full-size target', async () => {
    context([TADONG]);
    const view = await show();
    const heart = view.getByLabelText('Remove Tadong Summit Boys Residency from saved');
    expect(flat(heart)).toMatchObject({ width: 48, height: 48 });
    expect(flat(view.getByTestId('saved-heart'))).toMatchObject({
      width: 36,
      backgroundColor: t.colors.surface,
    });
    await fireEvent.press(heart);
    expect(toggle).toHaveBeenCalledWith({ id: 'a', name: 'Tadong Summit Boys Residency' });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('keeps each amenity icon beside its label and counts the rest', async () => {
    context([TADONG]);
    const view = await show();
    const pills = view.getAllByTestId('saved-amenity');
    expect(pills).toHaveLength(3);
    for (const pill of pills)
      expect(flat(pill)).toMatchObject({ ...ROW, backgroundColor: t.colors.pastelPurple });
    const more = view.getByTestId('saved-amenity-more');
    expect(within(more).getByText('+2 more')).toBeTruthy();
    expect(flat(more).backgroundColor).toBe(t.colors.cardBorder);
  });

  it.each([
    ['CCTV', Cctv],
    ['Geyser', Droplets],
    ['Meals', Utensils],
    ['Food', Utensils],
    ['Wi-Fi', Wifi],
    ['Wifi', Wifi],
    ['Laundry', WashingMachine],
    ['Parking', Car],
    ['Power backup', Zap],
    ['Study desk', LampDesk],
    ['Rooftop garden', Sparkles],
  ])('maps %s to its icon', (name, icon) => {
    expect(savedAmenityIcon(name, null)).toBe(icon);
  });

  it('shows the real quota on white, with dark status bar icons', async () => {
    context([TADONG, SICHEY]);
    const view = await show();
    expect(within(view.getByTestId('saved-quota')).getByText('2 of 150 saved')).toBeTruthy();
    expect(flat(view.getByTestId('saved-quota'))).toMatchObject({
      ...ROW,
      backgroundColor: t.colors.lavender,
    });
    expect(flat(view.getByTestId('saved-header'))).toMatchObject({
      backgroundColor: t.colors.surface,
      borderBottomWidth: 1,
      paddingTop: 48,
    });
    expect(setStatusBarStyle).toHaveBeenCalledWith('dark', true);
    expect(setStatusBarStyle).not.toHaveBeenCalledWith('light', true);
  });

  it('filters the loaded stays on the device', async () => {
    context([TADONG, SICHEY, GONE]);
    const view = await show();
    expect(view.getByText('3 saved stays')).toBeTruthy();
    const all = view.getByLabelText('Filter: All (3)');
    expect(all).toBeSelected();
    expect(flat(all)).toMatchObject({ ...ROW, backgroundColor: t.colors.navy });
    expect(flat(view.getByLabelText('Filter: Boys'))).toMatchObject({
      ...ROW,
      backgroundColor: t.colors.surface,
      borderWidth: 1,
    });

    for (const [label, expected] of [
      ['Verified', ['Tadong Summit Boys Residency']],
      ['Boys', ['Tadong Summit Boys Residency']],
      ['Co-ed', ['Stay b']],
    ] as const) {
      await fireEvent.press(view.getByLabelText(`Filter: ${label}`));
      expect(titles(view)).toEqual(expected);
      expect(view.getByText('Showing 1 of 3')).toBeTruthy();
    }

    await fireEvent.press(view.getByLabelText('Filter: Girls'));
    expect(view.getByTestId('saved-filtered-empty')).toBeTruthy();
    expect(view.queryByTestId('saved-empty')).toBeNull();
    const clear = view.getByLabelText('Clear filters');
    expect(flat(clear)).toMatchObject({ ...ROW, backgroundColor: t.colors.violet });
    await fireEvent.press(clear);
    expect(titles(view)).toHaveLength(3);
    expect(refetch).not.toHaveBeenCalled();
  });

  it('sorts by price on the device, with unpriced stays last, and back to the saved order', async () => {
    context([GONE, TADONG, GIRLS, SICHEY]);
    const view = await show();
    const tadong = 'Tadong Summit Boys Residency';
    const saveOrder = ['gone', tadong, 'Stay c', 'Stay b'];
    expect(titles(view)).toEqual(saveOrder);
    const pick = async (label: string) => {
      await fireEvent.press(view.getByLabelText(/^Sort: /));
      await fireEvent.press(view.getByRole('radio', { name: label }));
      expect(view.queryByTestId('saved-sort-menu')).toBeNull();
    };
    await pick('Price: high to low');
    expect(titles(view)).toEqual([tadong, 'Stay b', 'gone', 'Stay c']);
    expect(view.getByText('High to low')).toBeTruthy();
    await pick('Price: low to high');
    expect(titles(view)).toEqual(['Stay b', tadong, 'gone', 'Stay c']);
    expect(view.getByText('Low to high')).toBeTruthy();
    await pick('Recent');
    expect(titles(view)).toEqual(saveOrder);
    expect(refetch).not.toHaveBeenCalled();
  });

  it('opens a sort menu that closes without a change by the backdrop or Back', async () => {
    context([TADONG, SICHEY]);
    const view = await show();
    const trigger = () => view.getByLabelText('Sort: Recent');
    expect(flat(trigger())).toMatchObject({
      ...ROW,
      minHeight: 34,
      borderWidth: 1,
      backgroundColor: t.colors.surface,
    });
    expect(view.queryByTestId('saved-sort-menu')).toBeNull();

    await fireEvent.press(trigger());
    const recent = view.getByRole('radio', { name: 'Recent' });
    expect(recent).toBeChecked();
    expect(within(recent).getByTestId('saved-sort-check')).toBeTruthy();
    expect(view.getAllByTestId('saved-sort-check')).toHaveLength(1);
    expect(flat(recent)).toMatchObject({ ...ROW, backgroundColor: t.colors.lavender });
    expect(flat(view.getByRole('radio', { name: 'Price: low to high' }))).toMatchObject({
      ...ROW,
      backgroundColor: t.colors.surface,
      borderWidth: 1,
    });
    // Behind the menu, so VoiceOver skips it.
    const backdrop = view.getByTestId('saved-sort-backdrop', { includeHiddenElements: true });
    expect(flat(backdrop)).toMatchObject({ position: 'absolute', top: 0, bottom: 0 });
    await fireEvent.press(backdrop);
    expect(view.queryByTestId('saved-sort-menu')).toBeNull();

    await fireEvent.press(trigger());
    await fireEvent(view.getByTestId('saved-sort-menu'), 'requestClose');
    expect(view.queryByTestId('saved-sort-menu')).toBeNull();
    expect(trigger()).toBeTruthy();
    expect(titles(view)).toEqual(['Tadong Summit Boys Residency', 'Stay b']);
  });

  it('leaves room for the floating bar under the last card', async () => {
    context([SICHEY]);
    const view = await show();
    // The bar is 64pt high and starts 26pt above the edge here.
    expect(
      StyleSheet.flatten(view.getByTestId('saved-list').props.contentContainerStyle).paddingBottom,
    ).toBeGreaterThanOrEqual(64 + 26 + 16);
  });

  it.each([
    ['loading', null, { status: 'loading' }, {}, 'saved-loading'],
    ['error', null, { status: 'error' }, {}, 'saved-error'],
    ['empty', [], {}, {}, 'saved-empty'],
    ['guest', null, { status: 'idle' }, { mode: 'guest' }, 'saved-guest-prompt'],
    ['owner', null, { status: 'idle' }, { mode: 'unavailable' }, 'saved-unavailable-role'],
  ] as const)(
    'gives the %s state the header and a white card',
    async (_, items, list, over, id) => {
      context(items as never, list, over);
      const view = await show();
      expect(view.getByTestId('saved-header')).toBeTruthy();
      expect(flat(view.getByTestId(id))).toMatchObject({
        backgroundColor: t.colors.surface,
        borderWidth: 1,
      });
      if (id === 'saved-error') {
        await fireEvent.press(view.getByLabelText('Retry'));
        expect(refetch).toHaveBeenCalledTimes(1);
      }
    },
  );

  it('refreshes on pull', async () => {
    context([SICHEY]);
    const view = await show();
    await act(async () => view.getByTestId('saved-list').props.refreshControl.props.onRefresh());
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('wraps instead of cutting text at twice the text size', async () => {
    dimensions.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 2 });
    context([TADONG]);
    const view = await show();
    for (const text of ['Tadong Summit Boys Residency', 'Lower Sichey, Gangtok', '2 beds left'])
      expect(view.getByText(text).props.numberOfLines).toBeUndefined();
    expect(flat(view.getAllByTestId('saved-amenity')[0]!)).toMatchObject(ROW);
  });
});
