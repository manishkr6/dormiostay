import { initials } from '../../lib/audit-format';
import { HUES, roleTint } from '../../lib/console-colors';
import { cn } from '../../lib/utils';
import type { StateStyle } from './host-styles';

export function StatePill({
  state,
  prefix = '',
  srPrefix,
}: {
  /** Undefined for a state that this version of the page does not know. */
  state: StateStyle | undefined;
  prefix?: string;
  /** Read out only: for a table where the icon already tells the two kinds of state apart. */
  srPrefix?: string;
}) {
  if (!state) return null;
  const Icon = state.icon;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs leading-4 font-medium whitespace-nowrap',
        HUES[state.hue].soft,
      )}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5" />
      {srPrefix && <span className="sr-only">{srPrefix}</span>}
      {`${prefix}${state.label}`}
    </span>
  );
}

/** The API returns no photo of an applicant, so this shows initials. */
export function HostInitials({ name, large = false }: { name: string; large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border leading-none font-semibold',
        large ? 'h-11 w-11 text-sm' : 'h-9 w-9 text-xs',
        roleTint('owner'),
      )}
    >
      {initials(name)}
    </span>
  );
}
