import { useRef } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { revealOffset, useRevealFocusedField } from '../hooks/use-reveal-focused-field';

// An iPhone 18 Pro, with the keyboard and the Save and Continue bar below the form.
const VISIBLE = 320;
const LOW_ADDRESS = { top: 900, height: 68 };

describe('revealOffset', () => {
  it('brings a field from behind the bar into view, with its label and room below', () => {
    // On screen before the keyboard opened, and 200 below the bar afterwards.
    const y = revealOffset(LOW_ADDRESS, 380, VISIBLE)!;
    expect(LOW_ADDRESS.top - y).toBeGreaterThanOrEqual(28);
    expect(y + VISIBLE - (LOW_ADDRESS.top + LOW_ADDRESS.height)).toBeGreaterThanOrEqual(24);
    expect(revealOffset(LOW_ADDRESS, y, VISIBLE)).toBeNull();
  });

  it('moves a field that the bar only touches, and one above the visible part', () => {
    expect(revealOffset(LOW_ADDRESS, 660, VISIBLE)).toBe(844);
    expect(revealOffset(LOW_ADDRESS, 930, VISIBLE)).toBe(844);
  });

  it('leaves a field alone that can be seen well, or before anything was laid out', () => {
    expect(revealOffset(LOW_ADDRESS, 820, VISIBLE)).toBeNull();
    expect(revealOffset(LOW_ADDRESS, 0, 0)).toBeNull();
  });

  it('never scrolls above the start, and keeps the end of a tall field in view', () => {
    expect(revealOffset({ top: 20, height: 44 }, 100, VISIBLE)).toBe(0);
    expect(revealOffset({ top: 900, height: 400 }, 900, VISIBLE)).toBe(900 + 400 + 24 - VISIBLE);
  });
});

function Form({ scrollTo }: { scrollTo: jest.Mock }) {
  const scroll = useRef({ scrollTo } as unknown as ScrollView);
  const { scrollProps, contentProps } = useRevealFocusedField(scroll);
  return (
    <ScrollView testID="scroll" {...scrollProps}>
      <View testID="content" {...contentProps}>
        <TextInput />
      </View>
    </ScrollView>
  );
}

it('follows the focused field when the keyboard opens and when the focus moves', async () => {
  const scrollTo = jest.fn();
  const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput');
  focused.mockReturnValue(null as never);
  await render(<Form scrollTo={scrollTo} />);
  const layout = (height: number) =>
    fireEvent(screen.getByTestId('scroll'), 'layout', { nativeEvent: { layout: { height } } });
  await layout(700);
  expect(scrollTo).not.toHaveBeenCalled();

  const field = (top: number, height: number) =>
    focused.mockReturnValue({
      measureLayout: (_view: unknown, done: (...box: number[]) => void) => done(0, top, 0, height),
    } as never);
  await fireEvent.scroll(screen.getByTestId('scroll'), {
    nativeEvent: { contentOffset: { y: 380 } },
  });
  field(LOW_ADDRESS.top, LOW_ADDRESS.height);
  await layout(VISIBLE);
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 844, animated: true });

  field(1050, 68);
  await act(async () => screen.getByTestId('content').props.onFocus());
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 994, animated: true });
  focused.mockRestore();
});
