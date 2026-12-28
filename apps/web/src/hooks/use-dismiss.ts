import { useEffect, type RefObject } from 'react';

/** Closes an open panel on Escape, with the focus back on its button, or on a click elsewhere. */
export function useDismiss(
  open: boolean,
  close: () => void,
  panel: RefObject<HTMLElement | null>,
  button: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const onClick = ({ target }: MouseEvent) => {
      const inside = (element: HTMLElement | null) => element?.contains(target as Node);
      if (!inside(panel.current) && !inside(button.current)) close();
    };
    const onKey = ({ key }: KeyboardEvent) => {
      if (key !== 'Escape') return;
      close();
      button.current?.focus();
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close, panel, button]);
}
