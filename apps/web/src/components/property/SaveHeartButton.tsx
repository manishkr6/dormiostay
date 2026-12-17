import { useState } from 'react';
import { Heart } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useSavedProperties } from '../../lib/saved-properties-store';

export interface SaveHeartButtonProps {
  propertyId: string;
  propertyName: string;
  /** `card`: the round overlay on property cards; `icon`/`full`: the details page actions. */
  variant?: 'card' | 'icon' | 'full';
  /** Used only without a saved-properties provider (isolated previews and tests). */
  onFallbackClick?: (() => void) | undefined;
  className?: string;
}

/**
 * Accessible Save toggle shared by property cards and the details page (T-28).
 * The label names the property; `aria-pressed` reports whether it is saved; `aria-busy` marks a
 * change still waiting for the server. Hidden for Owners, Admins and when sign-in is closed.
 */
export function SaveHeartButton({
  propertyId,
  propertyName,
  variant = 'card',
  onFallbackClick,
  className,
}: SaveHeartButtonProps) {
  const saved = useSavedProperties();
  const [pulse, setPulse] = useState(0);
  if (saved && saved.mode === 'unavailable') return null;
  // Never a dead control: without the provider and a fallback there is nothing to do.
  if (!saved && !onFallbackClick) return null;

  const isSaved = saved ? saved.mode === 'tenant' && saved.isSaved(propertyId) : false;
  const pending = saved ? saved.isPending(propertyId) : false;
  const disabled = saved
    ? saved.mode === 'loading' || (saved.mode === 'tenant' && !saved.ready)
    : false;
  const label = `Save ${propertyName}`;

  const onClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!saved) {
      onFallbackClick?.();
      return;
    }
    if (saved.mode === 'tenant' && !isSaved) setPulse((n) => n + 1);
    saved.toggle({ id: propertyId, name: propertyName });
  };

  const heart = (
    <Heart
      key={pulse}
      className={cn(
        variant === 'card' ? 'h-4.5 w-4.5' : 'h-4 w-4',
        isSaved && 'fill-current',
        pulse > 0 && 'animate-heart-pop',
      )}
      aria-hidden="true"
    />
  );

  const common = {
    type: 'button' as const,
    onClick,
    disabled,
    'aria-pressed': isSaved,
    'aria-busy': pending || undefined,
    'data-saved': isSaved ? 'true' : 'false',
  };

  if (variant === 'full') {
    return (
      <button
        {...common}
        aria-label={label}
        className={cn(
          'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-border px-6 text-sm font-semibold transition hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-600/40 disabled:cursor-not-allowed disabled:opacity-60',
          isSaved ? 'text-rose-600' : 'text-primary-900',
          className,
        )}
      >
        {heart}
        <span aria-hidden="true">{isSaved ? 'Saved' : 'Save'}</span>
      </button>
    );
  }

  return (
    <button
      {...common}
      aria-label={label}
      title={isSaved ? 'Saved' : 'Save'}
      className={cn(
        variant === 'card'
          ? 'absolute top-2.5 right-2.5 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-surface/95 shadow-sm backdrop-blur transition-all hover:scale-110 hover:text-rose-500 active:scale-95'
          : 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100',
        isSaved ? 'text-rose-600' : variant === 'card' ? 'text-ink' : 'text-primary-900',
        className,
      )}
    >
      {heart}
    </button>
  );
}
