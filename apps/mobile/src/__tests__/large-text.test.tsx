/** At large text sizes, nothing that stays on the screen may cover the page or lose its way out. */
import React from 'react';
import { Keyboard, ScrollView } from 'react-native';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthGateModal } from '../components/auth-gate-modal';
import { HostApplicationSection } from '../components/host-application-section';
import { TAB_TITLE_MAX_SCALE, TabTitle } from '../components/tab-label';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../providers/session-context', () => ({
  useSession: () => ({ setIntendedDestination: jest.fn() }),
}));
const mockUser = { id: 'owner-1', role: 'owner', email_verified: true };
jest.mock('../providers/auth-context', () => ({
  useAuth: () => ({
    user: mockUser,
    sessionGeneration: 1,
    credentialForUser: () => 'bearer',
    refreshSession: async () => mockUser,
  }),
}));
jest.mock('../lib/client', () => ({ apiClient: async () => ({ application: null }) }));
jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({ locations: { data: [], isLoading: false, error: null } }),
}));

type Node = { type: unknown; parent: Node | null };
const inScrollView = (node: unknown) => {
  for (let at = node as Node | null; at; at = at.parent)
    if (at.type === 'RCTScrollView' || at.type === ScrollView) return true;
  return false;
};

afterEach(() => jest.restoreAllMocks());

it.each([
  [1, false],
  [1.35, false],
  [2, true],
  [3.57, true],
])(
  'puts the actions of the host application in the page at %s: %s',
  async (fontScale, inThePage) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const RN = require('react-native') as typeof import('react-native');
    jest
      .spyOn(RN, 'useWindowDimensions')
      .mockReturnValue({ width: 402, height: 874, scale: 3, fontScale });
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 402, height: 874 },
          insets: { top: 59, left: 0, right: 0, bottom: 34 },
        }}
      >
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}
        >
          <HostApplicationSection />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    const actions = await screen.findByTestId('host-actions');
    expect(within(actions).getByRole('button', { name: 'Save Draft' })).toBeTruthy();
    expect(within(actions).getByRole('button', { name: 'Continue' })).toBeTruthy();
    expect(inScrollView(actions)).toBe(inThePage);

    // With the actions in the page, an open keyboard would pull the answer out of view.
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await fireEvent.press(within(actions).getByRole('button', { name: 'Save Draft' }));
    expect(await screen.findByText(/Enter your full legal name/)).toBeTruthy();
    expect(dismiss).toHaveBeenCalledTimes(inThePage ? 1 : 0);
  },
);

it('scrolls the sign-in dialog, and keeps its close button out of the scrolling part', async () => {
  const onClose = jest.fn();
  await render(<AuthGateModal visible onClose={onClose} />);
  const close = screen.getByLabelText('Close sign in dialog');
  expect(inScrollView(close)).toBe(false);
  expect(inScrollView(screen.getByRole('button', { name: 'Sign in' }))).toBe(true);
  await fireEvent.press(close);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('limits how far the title above the signed-in tabs grows, because its header does not', async () => {
  await render(<TabTitle>Availability</TabTitle>);
  const title = screen.getByRole('heading', { name: 'Availability' });
  expect(title.props.maxFontSizeMultiplier).toBe(TAB_TITLE_MAX_SCALE);
  expect(title.props.numberOfLines).toBe(1);
});
