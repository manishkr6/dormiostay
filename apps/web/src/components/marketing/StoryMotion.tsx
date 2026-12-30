import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

/**
 * Razor-thin reading progress bar pinned to the top edge of the viewport.
 * Shows smooth scroll progress through editorial/storytelling pages.
 */
export function ScrollProgressBar() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let frame = 0;

    const update = () => {
      frame = 0;
      const doc = document.documentElement;
      const scrollable = Math.max(1, doc.scrollHeight - window.innerHeight);
      const next = Math.min(1, Math.max(0, window.scrollY / scrollable));
      setProgress(next);
    };

    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px] bg-transparent"
    >
      <div
        className="h-full origin-left bg-gradient-to-r from-[#5B3FF6] via-[#8B5CF6] to-[#10B981] transition-transform duration-150 ease-out motion-reduce:hidden"
        style={{ transform: `scaleX(${progress})` }}
      />
    </div>
  );
}

export interface StoryRevealProps {
  children: ReactNode;
  className?: string;
  /** Optional stagger delay in ms for sibling cards/paragraphs. */
  delayMs?: number;
  /** Slide direction for storytelling rhythm. */
  from?: 'up' | 'left' | 'right' | 'scale';
  /** Render immediately visible on first paint (e.g. above-the-fold hero). */
  immediate?: boolean;
}

/**
 * Progressive scroll-triggered reveal powered by IntersectionObserver.
 * Falls back immediately to visible when IntersectionObserver is unavailable
 * or when `prefers-reduced-motion: reduce` is active.
 */
export function StoryReveal({
  children,
  className,
  delayMs = 0,
  from = 'up',
  immediate = false,
}: StoryRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState<boolean>(() => {
    if (immediate) return true;
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return true;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
    return false;
  });

  useEffect(() => {
    if (visible || typeof IntersectionObserver === 'undefined') return;
    const node = ref.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -36px 0px' },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  const hiddenTransform =
    from === 'left'
      ? 'translate-x-5 opacity-0'
      : from === 'right'
        ? '-translate-x-5 opacity-0'
        : from === 'scale'
          ? 'scale-[0.96] opacity-0'
          : 'translate-y-6 opacity-0';

  return (
    <div
      ref={ref}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={cn(
        'transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] motion-reduce:translate-x-0 motion-reduce:translate-y-0 motion-reduce:scale-100 motion-reduce:opacity-100 motion-reduce:transition-none',
        visible ? 'translate-x-0 translate-y-0 scale-100 opacity-100' : hiddenTransform,
        className,
      )}
    >
      {children}
    </div>
  );
}
