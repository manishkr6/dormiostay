import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/utils';

const GAP = 12;
const EDGE = 8;

export interface TipPosition {
  /** The `data-mark` of the part of the graph that it describes. */
  mark: number;
  x: number;
  top: number;
  bottom: number;
}

/**
 * Follows the pointer over the parts of a graph that carry `data-mark`, or sits above one of them
 * for the keyboard. A touch has no hover, so it shows nothing that would then stay.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useGraphTip(graph: RefObject<HTMLElement | null>) {
  const [tip, setTip] = useState<(TipPosition & { keyboard: boolean }) | null>(null);
  const hide = useCallback(() => setTip(null), []);
  const showAt = useCallback(
    (mark: number) => {
      const box = graph.current?.querySelector(`[data-mark="${mark}"]`)?.getBoundingClientRect();
      if (!box) return setTip(null);
      const x = box.left + box.width / 2;
      setTip({ mark, x, top: box.top, bottom: box.bottom, keyboard: true });
    },
    [graph],
  );
  const point = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const part = (event.target as Element).closest('[data-mark]')?.getAttribute('data-mark');
    if (part == null) return hide();
    const { clientX: x, clientY: y } = event;
    setTip({ mark: Number(part), x, top: y, bottom: y, keyboard: false });
  };

  const shown = tip !== null;
  const keyboardMark = tip?.keyboard ? tip.mark : null;
  useEffect(() => {
    if (!shown) return;
    // Focus can scroll its card into view, so a keyboard tooltip moves along instead.
    const onScroll = () => (keyboardMark === null ? hide() : showAt(keyboardMark));
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && hide();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', hide);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', hide);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [shown, keyboardMark, hide, showAt]);

  return { tip, point, showAt, hide };
}

/** Drawn in the body, so that no card cuts it off, and kept inside the window. */
export function GraphTip({
  id,
  at,
  dot,
  children,
}: {
  id: string;
  at: TipPosition;
  dot: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const { offsetWidth: width, offsetHeight: height, style } = box.current!;
    const right = document.documentElement.clientWidth - EDGE - width;
    const above = at.top - GAP - height;
    style.left = `${Math.max(EDGE, Math.min(right, at.x - width / 2))}px`;
    style.top = `${above < EDGE ? at.bottom + GAP : above}px`;
  });
  return createPortal(
    <div
      ref={box}
      id={id}
      role="tooltip"
      className="pointer-events-none fixed top-0 left-0 z-[200] flex w-max max-w-[calc(100vw-16px)] items-center gap-1.5 rounded-lg border border-console-line bg-surface px-2.5 py-1.5 text-xs leading-4 font-medium whitespace-nowrap text-console-ink shadow-[0_8px_24px_-8px_rgba(24,23,58,0.25)] transition-[opacity,translate] duration-150 ease-out motion-reduce:transition-none starting:translate-y-1 starting:opacity-0"
    >
      <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', dot)} />
      <span>{children}</span>
    </div>,
    document.body,
  );
}
