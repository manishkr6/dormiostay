import type { LucideIcon } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { share } from '../../lib/chart';
import { HUES, type Hue } from '../../lib/console-colors';
import { cn } from '../../lib/utils';
import { BentoCard, IconTile } from './console-parts';
import { GraphTip, useGraphTip } from './GraphTip';
import type { Graph, Mark } from './kpi-graphs';

const number = (value: number) => value.toLocaleString('en-IN');
const text = ({ count, whole }: Mark) => `${number(count)} (${share(count, whole)})`;

export function KpiGrid({
  label,
  busy,
  children,
}: {
  label: string;
  busy: boolean;
  children: ReactNode;
}) {
  return (
    <ul
      aria-label={label}
      aria-busy={busy}
      className="grid list-none grid-cols-1 gap-3 p-0 min-[360px]:grid-cols-2 sm:gap-4 min-[1200px]:grid-cols-4"
    >
      {children}
    </ul>
  );
}

/** One figure above a queue. The whole card is a button that filters the queue. */
export function KpiCard({
  hue,
  icon,
  label,
  value,
  note,
  pill,
  lifted = false,
  ringed = true,
  action,
  pressed,
  onSelect,
  graph,
}: {
  hue: Hue;
  icon: LucideIcon;
  label: string;
  /** Undefined while it is not known. */
  value: number | undefined;
  note: string;
  pill?: string | undefined;
  lifted?: boolean;
  /** Off when the edge of a lifted card already shows that it is pressed. */
  ringed?: boolean;
  /** What a press does, read out after the figure. */
  action: string;
  pressed: boolean;
  onSelect: () => void;
  graph: Graph | undefined;
}) {
  const drawing = useRef<HTMLSpanElement>(null);
  const { tip, point, showAt, hide } = useGraphTip(drawing);
  const tipId = useId();
  const active = tip && graph?.marks[tip.mark] ? tip.mark : null;
  return (
    <BentoCard hue={hue} lifted={lifted}>
      <div className="flex items-center gap-2">
        <IconTile hue={hue} icon={icon} />
        <h2 className="min-w-0 flex-1 font-sans text-[13px]! leading-4! font-semibold text-console-ink">
          {label}
        </h2>
      </div>
      <div className="mt-2 flex min-h-12 items-center justify-between gap-3">
        <div className="flex shrink-0 flex-wrap items-center gap-x-2.5">
          <p className="text-[28px] leading-9 font-bold tracking-tight text-console-ink tabular-nums">
            {value === undefined ? '—' : number(value)}
          </p>
          {pill && (
            <span
              className={cn(
                'hidden shrink-0 rounded-full border px-2 text-[11px] leading-5 font-semibold whitespace-nowrap min-[480px]:inline',
                HUES[hue].soft,
              )}
            >
              {pill}
            </span>
          )}
        </div>
        {graph && (
          // Above the button of the card, so it can be pointed at. A click still filters.
          <span
            ref={drawing}
            aria-hidden="true"
            onClick={onSelect}
            onPointerEnter={point}
            onPointerMove={point}
            onPointerLeave={hide}
            className="relative z-1 flex min-w-0 cursor-pointer justify-end"
          >
            {graph.draw(active)}
          </span>
        )}
      </div>
      <p className="mt-1.5 text-xs leading-4 text-console-muted tabular-nums">
        {value === undefined ? 'Not available' : note}
      </p>
      {/* The whole card is the button. */}
      <button
        type="button"
        aria-pressed={pressed}
        aria-label={`${label}: ${value === undefined ? 'not available' : number(value)}. ${action}`}
        aria-describedby={active === null ? undefined : tipId}
        onClick={onSelect}
        onFocus={(event) => {
          // A click or a tap focuses the card too, and must not leave a tooltip behind.
          if (graph && event.currentTarget.matches(':focus-visible')) showAt(graph.first ?? 0);
        }}
        onBlur={hide}
        onKeyDown={(event) => {
          if (!graph || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
          event.preventDefault();
          const step = event.key === 'ArrowRight' ? 1 : -1;
          const from = active ?? (graph.first ?? 0) - step;
          showAt(Math.min(graph.marks.length - 1, Math.max(0, from + step)));
        }}
        className={cn(
          'absolute inset-0 rounded-2xl transition-colors hover:bg-violet-500/5 focus-visible:-outline-offset-2',
          pressed && ringed && 'ring-2 ring-console-accent/40 ring-inset',
        )}
      />
      {tip && active !== null && (
        <GraphTip id={tipId} at={tip} dot={graph!.marks[active]!.dot}>
          {graph!.marks[active]!.label} ·{' '}
          <strong className="font-bold tabular-nums">{text(graph!.marks[active]!)}</strong>
        </GraphTip>
      )}
    </BentoCard>
  );
}
