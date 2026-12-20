import { useEffect, useRef } from 'react';
import { useNavigation } from 'expo-router';

/**
 * Runs the latest `onFocus` each time the screen becomes the visible one. Tab screens stay
 * mounted, so returning to a tab does not trigger refetch-on-mount.
 */
export function useScreenFocus(onFocus: () => void): void {
  const navigation = useNavigation();
  const latest = useRef(onFocus);
  useEffect(() => {
    latest.current = onFocus;
  }, [onFocus]);
  useEffect(() => navigation.addListener('focus', () => latest.current()), [navigation]);
}
