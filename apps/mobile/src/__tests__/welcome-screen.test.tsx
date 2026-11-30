import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import WelcomeScreen from '../../app/welcome';
import { useSession } from '../providers/session-context';

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
}));

jest.mock('../providers/session-context', () => ({
  useSession: jest.fn(),
}));

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe('WelcomeScreen (Mobile)', () => {
  const mockSetHasSeenWelcome = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useSession as jest.Mock).mockReturnValue({
      isGuest: true,
      isAuthenticated: false,
      hasSeenWelcome: false,
      setHasSeenWelcome: mockSetHasSeenWelcome,
    });
  });

  const renderScreen = async () => {
    return await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <WelcomeScreen />
      </SafeAreaProvider>,
    );
  };

  it('renders branding, headline, and supporting text', async () => {
    const { getByText, getByLabelText } = await renderScreen();

    expect(getByText('Dormio')).toBeTruthy();
    expect(getByText('Stay')).toBeTruthy();
    expect(getByText('PGs • Hostels • Co-living')).toBeTruthy();
    expect(getByText('Find your')).toBeTruthy();
    expect(getByText('perfect ')).toBeTruthy();
    expect(getByText('stay.')).toBeTruthy();
    expect(
      getByText('Discover verified PGs, hostels and student stays near your campus.'),
    ).toBeTruthy();

    expect(getByLabelText('DormioStay Logo')).toBeTruthy();
    expect(
      getByLabelText('Scenic Sikkim Himalayan student accommodation terrace in Gangtok'),
    ).toBeTruthy();
  });

  it('navigates to signup when Get Started is pressed', async () => {
    const { getByLabelText } = await renderScreen();
    const getStartedButton = getByLabelText('Get Started');

    fireEvent.press(getStartedButton);

    expect(mockPush).toHaveBeenCalledWith('/auth/signup');
  });

  it('marks welcome seen and navigates to explore when Explore Stays is pressed', async () => {
    mockSetHasSeenWelcome.mockResolvedValueOnce(undefined);
    const { getByLabelText } = await renderScreen();
    const exploreButton = getByLabelText('Explore Stays');

    fireEvent.press(exploreButton);

    await waitFor(() => {
      expect(mockSetHasSeenWelcome).toHaveBeenCalledWith(true);
      expect(mockReplace).toHaveBeenCalledWith('/');
    });
  });

  it('navigates to login when Sign In link is pressed', async () => {
    const { getByLabelText } = await renderScreen();
    const signInButton = getByLabelText('Already have an account? Sign In');

    fireEvent.press(signInButton);

    expect(mockPush).toHaveBeenCalledWith('/auth/login');
  });
});
