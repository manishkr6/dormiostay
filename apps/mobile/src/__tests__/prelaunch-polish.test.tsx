/** Pre-launch fixes from the T-45 report: M2, M3 and M6. M5 is in t21m-photo-upload.test.tsx
 * and the first-launch Welcome screen in t45-journeys.test.tsx. */
import React from 'react';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type KeyboardEvent,
} from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthInput } from '../components/auth-input';
import { BottomTabBar } from '../components/bottom-tab-bar';
import { HomeHero } from '../components/home-hero';
import { TabLabel, useTabBarHeight } from '../components/tab-label';
import { RequestVisitSheet } from '../components/visits/RequestVisitSheet';
import LoginScreen from '../../app/auth/login';
import type { NativeVisitsSession, Snapshot } from '../lib/visits-session';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
const mockUser = { id: 'u1', role: 'tenant', email: 's@example.com', email_verified: true };
let mockStatus = 'guest';
jest.mock('../providers/auth-context', () => ({
  useAuth: () => ({
    status: mockStatus,
    user: mockStatus === 'guest' ? null : mockUser,
    sessionNotice: null,
    clearSessionNotice: jest.fn(),
    login: jest.fn(),
    logout: jest.fn(),
    credentialForUser: () => 'bearer',
    refreshSession: jest.fn(),
  }),
  useOptionalAuth: () => null,
}));
jest.mock('../lib/visits-session', () => ({
  ...jest.requireActual('../lib/visits-session'),
  useVisitsQueryClient: () => ({}),
}));

type TestInstance = ReturnType<typeof screen.getByText>;

const WINDOW = { width: 390, height: 844, scale: 3, fontScale: 1 };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const RN = require('react-native') as typeof import('react-native');
const useWindow = (over: Partial<typeof WINDOW> = {}) =>
  jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({ ...WINDOW, ...over });

const show = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      {ui}
    </SafeAreaProvider>,
  );

beforeEach(() => {
  mockStatus = 'guest';
  useWindow();
});
afterEach(() => jest.restoreAllMocks());

describe('M2: Next on the sign-in email field', () => {
  it('moves the focus to the password and keeps the keyboard open', async () => {
    const ref = React.createRef<TextInput>();
    const alone = await show(<AuthInput ref={ref} label="Field" />);
    const focus = jest.spyOn(Object.getPrototypeOf(ref.current!), 'focus');
    await alone.unmount();

    await show(<LoginScreen />);
    const email = screen.getByLabelText('Email address');
    expect(email.props.returnKeyType).toBe('next');
    expect(email.props.submitBehavior).toBe('submit');
    await fireEvent(email, 'submitEditing');
    expect(focus).toHaveBeenCalledTimes(1);
    expect((focus.mock.contexts[0] as TextInput).props.accessibilityLabel).toBe('Password');
  });
});

describe('M3: the iOS keyboard over the visit request', () => {
  const HEADER_GAP = 62; // the page behind stays visible above an iOS sheet
  const openSheet = async () => {
    mockStatus = 'authenticated';
    const listen = jest.spyOn(Keyboard, 'addListener');
    await show(
      <RequestVisitSheet
        visible
        propertyId="p1"
        propertyName="Sunrise PG"
        rooms={[]}
        session={
          {
            getRequestDraft: () => ({ date: '', time: '', roomId: '', message: '' }),
            setRequestDraft: jest.fn(),
          } as unknown as NativeVisitsSession
        }
        snapshot={{ requests: {}, known: {}, checking: null } as unknown as Snapshot}
        now={Date.parse('2026-12-21T04:00:00Z')}
        onClose={jest.fn()}
        onViewMyVisits={jest.fn()}
      />,
    );
    const send = screen.getByRole('button', { name: 'Send visit request' });
    const above = (match: (node: TestInstance) => boolean) => {
      let node: TestInstance | null = send;
      while (node && !match(node)) node = node.parent;
      return node!;
    };
    const avoiding = above((n) => StyleSheet.flatten(n.props.style)?.paddingBottom === 0);
    return { listen, avoiding, sheet: above((n) => n.type === 'RNCSafeAreaView') };
  };
  const layout = (y: number, height: number) => ({
    persist: () => {},
    nativeEvent: { layout: { x: 0, y, width: 390, height } },
  });

  it('lifts Send above the keyboard by the full overlap, including the gap above the sheet', async () => {
    const { listen, avoiding, sheet } = await openSheet();
    const sheetHeight = WINDOW.height - HEADER_GAP;
    await fireEvent(sheet, 'layout', layout(0, sheetHeight));
    await fireEvent(avoiding, 'layout', layout(0, sheetHeight - 34));

    const keyboardTop = 508;
    const onShow = listen.mock.calls.find(([name]) => name === 'keyboardWillShow')![1];
    await act(async () =>
      onShow({
        duration: 0,
        easing: 'keyboard',
        endCoordinates: { screenX: 0, screenY: keyboardTop, width: 390, height: 336 },
      } as KeyboardEvent),
    );
    // Bottom of the form on the screen, minus the top of the keyboard.
    const overlap = HEADER_GAP + (sheetHeight - 34) - keyboardTop;
    expect(avoiding).toHaveStyle({ paddingBottom: overlap });
  });

  it('scrolls to the message only while the message is being written', async () => {
    const scrollToEnd = jest.fn();
    await openSheet();
    const message = screen.getByLabelText('Message for the owner (optional)');
    let list: TestInstance | null = message;
    while (list && list.type !== 'RCTScrollView') list = list.parent;
    const spy = jest.spyOn(ScrollView.prototype, 'scrollToEnd').mockImplementation(scrollToEnd);
    await fireEvent(list!, 'layout', layout(0, 500));
    expect(scrollToEnd).not.toHaveBeenCalled();
    await fireEvent(message, 'focus');
    await fireEvent(list!, 'layout', layout(0, 260)); // the keyboard has taken its space
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
    await fireEvent(message, 'blur');
    await fireEvent(list!, 'layout', layout(0, 500));
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});

describe('M6: large text', () => {
  const MAX = 1.3;

  it('limits how far the guest tab labels grow, and offers them enlarged on iOS', async () => {
    useWindow({ fontScale: 3.1 });
    await show(<BottomTabBar activeTab="explore" />);
    for (const label of ['Explore', 'Saved', 'Visits', 'Notifications', 'Profile']) {
      const text = screen.getByText(label);
      expect(text.props.maxFontSizeMultiplier).toBe(MAX);
      expect(text.props.allowFontScaling).not.toBe(false);
      expect(text.props.numberOfLines).toBeUndefined(); // never cut off
      const tab = screen.getByRole('tab', { name: `${label} tab` });
      expect(tab.props.accessibilityShowsLargeContentViewer).toBe(true);
      expect(tab.props.accessibilityLargeContentTitle).toBe(label);
    }
  });

  function Height() {
    return <Text testID="height">{useTabBarHeight()}</Text>;
  }

  it.each([
    [0.8, 56],
    [1, 56],
    [1.3, 61],
    [3.1, 61],
  ])('fits the signed-in tab bar to its labels at text size %s', async (fontScale, height) => {
    useWindow({ fontScale });
    await show(
      <>
        <TabLabel color="#000">Notifications</TabLabel>
        <Height />
      </>,
    );
    expect(screen.getByTestId('height')).toHaveTextContent(String(height));
    const label = screen.getByText('Notifications');
    expect(label.props).toMatchObject({ adjustsFontSizeToFit: true, maxFontSizeMultiplier: MAX });
    // A fixed line height would cut the scaled letters.
    expect(StyleSheet.flatten(label.props.style).lineHeight).toBeUndefined();
  });

  it('keeps the wordmark whole and the header buttons on the screen', async () => {
    useWindow({ fontScale: 3.1 });
    await show(<HomeHero onOpenSearch={jest.fn()} />);
    const wordmark = screen.getByLabelText('DormioStay');
    expect(wordmark.props.maxFontSizeMultiplier).toBe(MAX);
    expect(screen.getByRole('button', { name: 'Notifications' }).parent).toHaveStyle({
      flexShrink: 0,
    });
    expect(screen.getByText('PGs • Hostels • Co-living').parent).toHaveStyle({ flexShrink: 1 });
  });
});
