import { CornerDownLeft, FileClock, Search, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  AUDIT_ACTIONS,
  AUDIT_ACTOR_ROLES,
  auditLabel,
  type AuditFilters,
} from '../../lib/admin-overview-api';
import { auditTitle, shortId } from '../../lib/audit-format';
import { cn } from '../../lib/utils';
import { ADMIN_LINKS } from './nav';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_ACTIONS = 6;

/** What the audit log page applies when the search opens it. It travels outside the URL. */
export interface AuditJump {
  audit: Pick<AuditFilters, 'action' | 'actor_role' | 'target_id'>;
}
interface Result {
  key: string;
  icon: LucideIcon;
  label: string;
  hint: string;
  to: string;
  state?: AuditJump;
}

/** The matches, and how many audit actions match in all: the list shows only the first few. */
function find(text: string): { results: Result[]; actions: number } {
  const query = text.trim().toLowerCase();
  const audit = (label: string, filter: AuditJump['audit']): Result => ({
    key: label,
    icon: FileClock,
    label,
    hint: 'Audit log',
    to: '/admin/audit',
    state: { audit: filter },
  });
  if (UUID.test(query))
    return { results: [audit(`Target ${shortId(query)}`, { target_id: query })], actions: 0 };
  const has = (label: string) => label.toLowerCase().includes(query);
  const pages = ADMIN_LINKS.filter(({ label }) => has(label)).map(
    ({ label, to, icon }): Result => ({ key: to, icon, label, hint: 'Page', to }),
  );
  if (!query) return { results: pages, actions: 0 };
  const actions = AUDIT_ACTIONS.filter(
    (action) => has(auditTitle(action)) || action.includes(query),
  );
  const results = [
    ...pages,
    ...AUDIT_ACTOR_ROLES.filter((role) => has(`actor ${role}`) || has(`${role} events`)).map(
      (role) => audit(`${auditLabel(role)} events`, { actor_role: role }),
    ),
    ...actions.slice(0, MAX_ACTIONS).map((action) => audit(auditTitle(action), { action })),
  ];
  return { results, actions: actions.length };
}

const isMac = () => /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

/** Opens Admin pages, or the audit log with a filter. It never searches names or emails. */
export function QuickSearch({
  className,
  onShortcut,
  onDone,
}: {
  className?: string;
  /** Runs before the shortcut focuses the field, which can be hidden on a narrow screen. */
  onShortcut: () => void;
  onDone: () => void;
}) {
  const id = useId();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const { results, actions } = find(text);
  const current = results[active];

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return;
      if (event.altKey || event.shiftKey) return;
      // An open dialog keeps the focus inside, so the shortcut waits until it is closed.
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      event.preventDefault();
      onShortcut();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onShortcut]);

  const choose = (result: Result) => {
    setText('');
    setOpen(false);
    setActive(0);
    input.current?.blur();
    onDone();
    void navigate(result.to, result.state ? { state: result.state } : {});
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (move && results.length > 0) {
      event.preventDefault();
      setActive(open ? (active + move + results.length) % results.length : 0);
      setOpen(true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (open && current) choose(current);
    } else if (event.key === 'Escape') {
      if (open) setOpen(false);
      else {
        setText('');
        input.current?.blur();
        onDone();
      }
    }
  };

  return (
    <div role="search" className={cn('relative', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-console-muted"
      />
      <input
        ref={input}
        role="combobox"
        aria-label="Search the Admin console"
        aria-expanded={open}
        aria-controls={`${id}-results`}
        aria-autocomplete="list"
        aria-activedescendant={open && current ? `${id}-${active}` : undefined}
        placeholder="Search actions, UUIDs…"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="h-10 w-full rounded-[10px] border border-console-line bg-surface pr-14 pl-9 text-base text-console-ink placeholder:text-console-muted hover:border-[#cdc8e3] sm:text-sm"
      />
      <kbd
        aria-hidden="true"
        className="pointer-events-none absolute top-2.5 right-2.5 hidden rounded-md bg-[#eeedf5] px-1.5 font-sans text-[11px] leading-5 text-console-muted lg:block"
      >
        {isMac() ? '⌘K' : 'Ctrl K'}
      </kbd>
      <div
        hidden={!open}
        // Keeps the focus in the field while an option is pressed.
        onMouseDown={(event) => event.preventDefault()}
        className="absolute inset-x-0 top-full z-10 mt-2 max-h-[60vh] lg:right-0 lg:left-auto lg:w-96 overflow-y-auto rounded-xl border border-console-line bg-surface p-1.5 shadow-pop"
      >
        <ul
          id={`${id}-results`}
          role="listbox"
          aria-label="Search results"
          className="m-0 list-none p-0"
        >
          {results.map((result, index) => (
            <li
              key={result.key}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              onPointerMove={() => setActive(index)}
              onClick={() => choose(result)}
              className={cn(
                'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm leading-5 text-console-ink',
                index === active && 'bg-console-tint',
              )}
            >
              <result.icon aria-hidden="true" className="h-4 w-4 shrink-0 text-console-muted" />
              <span className="min-w-0 flex-1 truncate">{result.label}</span>
              <span className="shrink-0 text-xs text-console-muted">{result.hint}</span>
              {index === active && (
                <CornerDownLeft aria-hidden="true" className="h-3.5 w-3.5 text-console-muted" />
              )}
            </li>
          ))}
        </ul>
        {actions > MAX_ACTIONS && (
          <p role="status" className="m-0 px-2.5 py-2 text-[13px] leading-5 text-console-muted">
            Showing {MAX_ACTIONS} of {actions} matching actions. Open Audit log to filter by any
            action.
          </p>
        )}
        {results.length === 0 && (
          <p role="status" className="m-0 px-2.5 py-2 text-[13px] leading-5 text-console-muted">
            No page or action matches. For one record, paste its full ID. Names and email addresses
            are not searched here.
          </p>
        )}
      </div>
    </div>
  );
}
