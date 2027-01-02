import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { LaunchIntroOverlay, shouldPlayLaunchIntro } from '../components/LaunchIntroOverlay';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

describe('LaunchIntroOverlay', () => {
  it('skips, calls onFinish, and does not replay after remount', async () => {
    jest.useFakeTimers();
    const onFinish = jest.fn();
    expect(shouldPlayLaunchIntro()).toBe(true);
    const first = await render(<LaunchIntroOverlay start onFinish={onFinish} />);
    expect(shouldPlayLaunchIntro()).toBe(false);

    expect(screen.getByTestId('launch-intro-overlay')).toBeTruthy();
    expect(screen.getByTestId('launch-intro-logo')).toBeTruthy();
    expect(screen.getByTestId('launch-intro-ripple-one')).toBeTruthy();
    expect(screen.getByTestId('launch-intro-ripple-two')).toBeTruthy();
    expect(screen.getByTestId('launch-intro-progress-track')).toBeTruthy();
    expect(screen.getByTestId('launch-intro-progress')).toBeTruthy();
    await fireEvent(screen.getByTestId('launch-intro-logo'), 'load');
    await fireEvent.press(screen.getByLabelText('Skip intro'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(180);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('launch-intro-overlay')).toBeNull();

    await first.unmount();
    await render(<LaunchIntroOverlay start onFinish={onFinish} />);
    expect(screen.queryByTestId('launch-intro-overlay')).toBeNull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});
