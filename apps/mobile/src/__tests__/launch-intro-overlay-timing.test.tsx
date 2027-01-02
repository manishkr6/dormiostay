import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { LaunchIntroOverlay } from '../components/LaunchIntroOverlay';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

it('unmounts by the safety deadline if the UI completion callback is skipped', async () => {
  jest.useFakeTimers();
  const onFinish = jest.fn();
  await render(<LaunchIntroOverlay start onFinish={onFinish} />);
  await fireEvent(screen.getByTestId('launch-intro-logo'), 'load');

  await act(async () => {
    await jest.advanceTimersByTimeAsync(1850);
  });

  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('launch-intro-overlay')).toBeNull();
  jest.useRealTimers();
});
