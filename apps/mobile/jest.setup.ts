// Mock native modules for Jest testing environment

jest.mock('expo-font', () => ({
  isLoaded: jest.fn(() => true),
  loadAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('react-native-reanimated', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Image, View } = require('react-native') as typeof import('react-native');
  const identity = (value: unknown) => value;
  return {
    __esModule: true,
    default: { Image, View },
    useReducedMotion: jest.fn(() => false),
    useSharedValue: jest.fn((value: unknown) => {
      const shared = {
        value,
        get: () => shared.value,
        set: (next: unknown) => {
          shared.value = typeof next === 'function' ? next(shared.value) : next;
        },
      };
      return shared;
    }),
    useAnimatedStyle: jest.fn((getStyle: () => unknown) => getStyle()),
    interpolate: jest.fn((_value: number, _input: number[], output: number[]) => output[0]),
    withTiming: jest.fn((value: unknown) => value),
    withSpring: jest.fn((value: unknown) => value),
    withDelay: jest.fn((_delay: number, value: unknown) => value),
    withSequence: jest.fn((...values: unknown[]) => values[values.length - 1]),
    withRepeat: jest.fn((value: unknown) => value),
    cancelAnimation: jest.fn(),
    Easing: { out: identity, inOut: identity, cubic: identity, sin: identity },
  };
});

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (callback: (...args: unknown[]) => unknown, ...args: unknown[]) =>
    callback(...args),
}));

jest.mock('expo-network', () => ({
  getNetworkStateAsync: jest.fn(() =>
    Promise.resolve({ isConnected: true, isInternetReachable: true }),
  ),
  addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('expo-video', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native') as typeof import('react-native');
  return {
    useVideoPlayer: jest.fn(
      (source: unknown, setup?: (player: Record<string, unknown>) => void) => {
        const player = {
          source,
          loop: false,
          muted: false,
          play: jest.fn(),
          pause: jest.fn(),
          addListener: jest.fn(() => ({ remove: jest.fn() })),
        };
        setup?.(player);
        return player;
      },
    ),
    VideoView: (props: Record<string, unknown>) => React.createElement(View, props),
  };
});
