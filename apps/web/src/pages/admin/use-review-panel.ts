import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

interface Selection {
  id: string;
  view: string;
  /** Chosen by the page, not by the Admin. */
  automatic: boolean;
}

/**
 * Which row of a queue is under review, and where the focus goes. The review belongs to one `view`
 * of the list (a status and a page), so another view closes it.
 */
export function useReviewPanel({
  view,
  split,
  first,
  rowId,
  onSelect,
}: {
  view: string;
  /** The panel is beside the list, not a drawer over it. */
  split: boolean;
  /** The first row, once it is loaded. */
  first: string | undefined;
  /** The `id` attribute of the button of a row. */
  rowId: (row: { id: string }) => string;
  /** Another row was chosen. */
  onSelect: () => void;
}) {
  const [selection, setSelection] = useState<Selection | null>(null);
  // The panel opens by itself, but a drawer would cover the list, so that takes a choice.
  const selectedId =
    selection?.view === view && (split || !selection.automatic) ? selection.id : null;
  const [closedView, setClosedView] = useState<string | null>(null);
  // Set once for each view and then kept, so a refresh that reorders the rows never puts another
  // row under a decision that is being written.
  if (split && first && selection?.view !== view && closedView !== view)
    setSelection({ id: first, view, automatic: true });

  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusPanel = useRef(false);
  const lastOpened = useRef<string | null>(null);
  // Opened with the keyboard: continue inside the panel. The drawer does this by itself.
  useEffect(() => {
    if (!focusPanel.current) return;
    focusPanel.current = false;
    panel.current?.focus();
  }, [selection]);

  const select = (id: string) => {
    if (id === selectedId) return;
    setSelection({ id, view, automatic: false });
    onSelect();
  };
  const restoreFocus = () => {
    const id = lastOpened.current;
    // A decision can take the row out of the list.
    ((id && document.getElementById(rowId({ id }))) || heading.current)?.focus();
  };
  return {
    selectedId,
    panel,
    heading,
    select,
    restoreFocus,
    open: (id: string, fromKeyboard: boolean) => {
      if (split && fromKeyboard) {
        if (id === selectedId) panel.current?.focus();
        else focusPanel.current = true;
      }
      select(id);
    },
    close: () => {
      if (selectedId === null) return;
      lastOpened.current = selectedId;
      setSelection(null);
      setClosedView(view);
      if (split) restoreFocus();
    },
    /** Forgets the choice, for another filter. */
    reset: () => {
      setSelection(null);
      setClosedView(null);
    },
  };
}

/** Escape and the arrow keys on the buttons of the rows, whose ids are `ids`. */
export function onRowKey(
  event: KeyboardEvent<HTMLElement>,
  ids: string[],
  { onMove, onClose }: { onMove: (row: number) => void; onClose: () => void },
) {
  if (event.key === 'Escape') return onClose();
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const row = ids.indexOf((event.target as HTMLElement).id);
  if (row < 0) return;
  event.preventDefault();
  const next = row + (event.key === 'ArrowDown' ? 1 : -1);
  if (!ids[next]) return;
  document.getElementById(ids[next])?.focus();
  onMove(next);
}
