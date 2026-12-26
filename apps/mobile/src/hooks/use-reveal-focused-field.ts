import { useCallback, useRef, type RefObject } from 'react';
import {
  TextInput,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
  type View,
} from 'react-native';

/** Leaves the label of the field in view above it. */
const ROOM_ABOVE = 56;
const ROOM_BELOW = 24;
/** The part of the visible area that stays free below a field, for what opens under it. */
const FREE_BELOW = 0.4;

/**
 * Where to scroll so that a field can be seen while it is typed in, or null when it already can.
 * `visible` is the height that the keyboard and a bar above it leave to the scroll view.
 */
export function revealOffset(
  field: { top: number; height: number },
  offset: number,
  visible: number,
): number | null {
  if (visible <= 0) return null;
  const bottom = field.top + field.height;
  const lowest = offset + visible - Math.max(ROOM_BELOW, visible * FREE_BELOW);
  if (field.top >= offset && bottom <= lowest) return null;
  // A field that is too tall for both keeps its end in view, where the text is being added.
  const target = Math.max(0, field.top - ROOM_ABOVE, bottom + ROOM_BELOW - visible);
  return Math.abs(target - offset) < 1 ? null : target;
}

/**
 * Keeps the focused field of a form above a bar that sits on the keyboard. iOS would scroll it to
 * the keyboard only, which leaves it behind the bar.
 */
export function useRevealFocusedField(scrollView: RefObject<ScrollView | null>) {
  const content = useRef<View>(null);
  const offset = useRef(0);
  const visible = useRef(0);

  const reveal = useCallback(() => {
    const field = TextInput.State.currentlyFocusedInput();
    if (!field || !content.current) return;
    // Within the content, so that a scroll that is still running makes no difference.
    field.measureLayout(
      content.current,
      (_left, top, _width, height) => {
        const y = revealOffset({ top, height }, offset.current, visible.current);
        if (y !== null) scrollView.current?.scrollTo({ y, animated: true });
      },
      () => undefined,
    );
  }, [scrollView]);

  return {
    scrollProps: {
      scrollEventThrottle: 16,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current = event.nativeEvent.contentOffset.y;
      },
      // The keyboard, or a message in the bar, changes how much can be seen.
      onLayout: (event: LayoutChangeEvent) => {
        visible.current = event.nativeEvent.layout.height;
        reveal();
      },
      // A field grows with its text.
      onContentSizeChange: reveal,
    },
    /** For the one view that holds all of the content. Focus events of its fields bubble to it. */
    contentProps: { ref: content, collapsable: false, onFocus: reveal },
  };
}
