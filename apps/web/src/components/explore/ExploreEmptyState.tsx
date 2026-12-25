import type { ReactNode } from 'react';
import { Compass, MapPinned, SearchX } from 'lucide-react';

const ICONS = { area: MapPinned, filters: SearchX, none: Compass };

/** The one look of every "nothing here" answer; the page decides which one is true. */
export function ExploreEmptyState({
  kind,
  title,
  description,
  action,
  children,
}: {
  kind: keyof typeof ICONS;
  title: string;
  description: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const Icon = ICONS[kind];
  return (
    <div className="rounded-[18px] border border-[#E6E2F2] bg-white px-5 py-10 text-center sm:px-8">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F4F1FD] text-[#6D4AFF]">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-xl! font-bold! text-[#1E1B4B]">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#5B5578]">{description}</p>
      {action && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">{action}</div>
      )}
      {children}
    </div>
  );
}
