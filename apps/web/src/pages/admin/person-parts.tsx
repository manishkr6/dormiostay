import { Check, Copy } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { cn } from '../../lib/utils';

/** `undefined` comes from an API that does not send names yet, so nothing is said about it. */
type Name = string | null | undefined;

/** A person in a table row: the name if there is one, and the address on one line. */
export function PersonLines({ name, email }: { name: Name; email: string }) {
  const known = name?.trim();
  return (
    // A long address is cut and does not widen the column.
    <span className="block contain-inline-size">
      {known && (
        <span title={known} className="block truncate leading-4 font-medium text-ink">
          {known}
        </span>
      )}
      <span title={email} className="block truncate leading-4 text-muted">
        {email}
      </span>
    </span>
  );
}

/** A person in a review, with a button that copies the whole address. */
export function Person({ name, email }: { name: Name; email: string }) {
  const id = useId();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = window.setTimeout(() => setState('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  const copied = state === 'copied';
  const Icon = copied ? Check : Copy;
  const known = name?.trim();
  return (
    <>
      {known ? (
        <span className="block font-semibold text-console-ink">{known}</span>
      ) : (
        name !== undefined && <span className="block text-xs text-muted">Name not provided</span>
      )}
      <span className="flex min-w-0 items-center gap-1">
        {/* Without clipboard access the whole address is shown, so that it can be selected. */}
        <span
          id={id}
          title={email}
          className={cn(
            'min-w-0 text-xs leading-5 text-muted',
            state === 'failed' ? 'break-all' : 'truncate',
          )}
        >
          {email}
        </span>
        <button
          type="button"
          aria-label="Copy email"
          aria-describedby={id}
          title="Copy email"
          onClick={() => void copy()}
          className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center gap-1 rounded-md px-1 text-[11px] leading-4 font-medium text-console-accent-strong transition-colors hover:bg-violet-100 pointer-coarse:h-11 pointer-coarse:min-w-11"
        >
          <Icon aria-hidden="true" className="h-3.5 w-3.5" />
          {copied && 'Copied'}
        </button>
        <span aria-live="polite" className="sr-only">
          {copied && 'Email copied.'}
          {state === 'failed' && 'Could not copy. The full email is shown.'}
        </span>
      </span>
    </>
  );
}
