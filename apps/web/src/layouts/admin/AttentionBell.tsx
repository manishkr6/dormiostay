import { Bell, ChevronRight } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useDismiss } from '../../hooks/use-dismiss';
import type { AdminOverview } from '../../lib/admin-overview-api';

const ITEMS = [
  { name: 'pending_hosts', one: 'host waiting for review', to: '/admin/hosts' },
  { name: 'pending_listings', one: 'listing waiting for review', to: '/admin/properties' },
  { name: 'open_reports', one: 'open report', to: '/admin/reports' },
  { name: 'failed_emails', one: 'failed email', to: '/admin/email-status' },
] as const;
const plural = (text: string) => text.replace(/^(host|listing)|(report|email)$/, '$&s');

/** The open work that the overview API counts. There is no separate Admin inbox. */
export function AttentionBell({ counts }: { counts: AdminOverview['counts'] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, panel, button);
  const items = ITEMS.filter(({ name }) => counts[name] > 0);
  const total = items.reduce((sum, { name }) => sum + counts[name], 0);
  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-label={`Needs attention: ${total}`}
        title="Needs attention"
        onClick={() => setOpen(!open)}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-console-ink transition-colors hover:bg-console-tint pointer-coarse:h-11 pointer-coarse:w-11"
      >
        <Bell aria-hidden="true" className="h-[18px] w-[18px]" />
        {total > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 min-w-[18px] rounded-full border-2 border-surface bg-console-accent px-1 text-center text-[10px] leading-3.5 font-semibold text-white tabular-nums"
          >
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>
      {open && (
        <div
          ref={panel}
          className="absolute top-full right-0 z-10 mt-2 w-72 max-w-[calc(100vw-32px)] rounded-xl border border-console-line bg-surface p-2 shadow-pop"
        >
          <p className="m-0 px-2.5 py-1.5 text-xs leading-4 font-semibold text-console-muted">
            Needs attention
          </p>
          {items.length === 0 ? (
            <p className="m-0 px-2.5 pt-1 pb-2 text-sm leading-5 text-console-ink">
              Nothing is waiting.
            </p>
          ) : (
            <ul className="m-0 list-none p-0">
              {items.map(({ name, one, to }) => (
                <li key={name}>
                  <Link
                    to={to}
                    onClick={close}
                    className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-sm leading-5 text-console-ink no-underline hover:bg-console-tint"
                  >
                    <span className="min-w-6 font-semibold tabular-nums">{counts[name]}</span>
                    <span className="flex-1">{counts[name] === 1 ? one : plural(one)}</span>
                    <ChevronRight aria-hidden="true" className="h-4 w-4 text-console-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
