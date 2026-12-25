import React from 'react';
import { Pressable, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ResultsSheet, type SheetState } from '../components/map/results-sheet';

jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));

type Point = [x: number, y: number];
type Handlers = Record<string, (event: unknown) => unknown>;

/** Plays one gesture on the sheet's header. Each frame lists the fingers that are down. */
async function gesture(frames: Point[][], frameMs = 16) {
  const handlers = screen.getByTestId('results-sheet-handle').props as Handlers;
  let previous = frames[0]!;
  let claimed = false;
  const event = (points: Point[], time: number, active = points.length) => ({
    nativeEvent: { touches: points },
    touchHistory: {
      numberActiveTouches: active,
      indexOfSingleActiveTouch: active === 1 ? 0 : -1,
      mostRecentTimeStamp: time,
      touchBank: points.map(([x, y], i) => {
        const [px, py] = previous[i] ?? [x, y];
        return {
          touchActive: true,
          startPageX: frames[0]![0]![0],
          startPageY: frames[0]![0]![1],
          startTimeStamp: 0,
          currentPageX: x,
          currentPageY: y,
          currentTimeStamp: time,
          previousPageX: px,
          previousPageY: py,
          previousTimeStamp: time - frameMs,
        };
      }),
    },
  });
  await act(async () => {
    handlers.onStartShouldSetResponderCapture!(event(frames[0]!, 1));
    let time = 1;
    for (const points of frames.slice(1)) {
      time += frameMs;
      const e = event(points, time);
      if (!claimed) {
        handlers.onMoveShouldSetResponderCapture!(e);
        claimed = handlers.onMoveShouldSetResponder!(e) === true;
        if (claimed) handlers.onResponderGrant!(e);
      } else handlers.onResponderMove!(e);
      previous = points;
    }
    if (claimed) handlers.onResponderRelease!(event(previous, time, 0));
  });
  return claimed;
}
const path = (to: Point, steps = 8): Point[][] =>
  Array.from({ length: steps + 1 }, (_, i) => [
    [200 + (to[0] * i) / steps, 500 + (to[1] * i) / steps],
  ]);

const onStateChange = jest.fn();
const show = (state: SheetState = 'collapsed') =>
  render(
    <ResultsSheet
      areaHeight={600}
      bottomInset={98}
      state={state}
      onStateChange={onStateChange}
      title="Stays in this area"
    >
      <Pressable accessibilityLabel="A stay" accessibilityRole="button">
        <Text>A stay</Text>
      </Pressable>
    </ResultsSheet>,
  );
beforeEach(() => jest.clearAllMocks());

describe('results sheet gestures', () => {
  it('opens on a deliberate drag or flick up, and closes on a drag down', async () => {
    await show();
    // Slow: ends nearest to the half height.
    expect(await gesture(path([0, -140]), 100)).toBe(true);
    expect(onStateChange).toHaveBeenLastCalledWith('half');
    onStateChange.mockClear();
    await gesture(path([0, -60]), 8);
    expect(onStateChange).toHaveBeenLastCalledWith('half');
    await screen.unmount();
    await show('half');
    await gesture(path([4, 160]), 100);
    expect(onStateChange).toHaveBeenLastCalledWith('collapsed');
  });

  it('takes a sideways pan along the map edge, so it is no press, and stays put', async () => {
    await show();
    expect(await gesture(path([120, -20]), 8)).toBe(true);
    expect(onStateChange).not.toHaveBeenCalled();
  });

  it('ignores a pinch that has a finger on the header, even when it starts as a drag', async () => {
    await show();
    await gesture(
      [
        [
          [200, 500],
          [200, 300],
        ],
        [
          [200, 480],
          [200, 320],
        ],
        [
          [200, 400],
          [200, 380],
        ],
      ],
      16,
    );
    expect(onStateChange).not.toHaveBeenCalled();
    const [start, first, second] = path([0, -90], 3) as [Point[], Point[], Point[]];
    await gesture([
      start,
      first,
      second,
      [second[0]!, [100, 200]],
      [
        [200, 300],
        [100, 150],
      ],
    ]);
    expect(onStateChange).not.toHaveBeenCalled();
  });

  it('ignores a quick twitch', async () => {
    await show();
    await gesture(path([0, -18], 2), 8);
    expect(onStateChange).not.toHaveBeenCalled();
  });

  it('has a handle only in the middle, and no touchable rows while collapsed', async () => {
    await show();
    const handle = screen.getByRole('button', { name: 'Expand results' });
    expect(handle).toHaveStyle({ width: 96 });
    const body = screen.getByTestId('results-sheet-body', { includeHiddenElements: true });
    expect(body.props.pointerEvents).toBe('none');
    await fireEvent.press(handle);
    expect(onStateChange).toHaveBeenCalledWith('half');
  });
});
