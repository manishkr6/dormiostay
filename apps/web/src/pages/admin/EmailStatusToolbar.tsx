import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { EMAIL_CATEGORIES, type EmailCategory } from '../../lib/email-status-api';
import { STATUS_LABELS } from '../../lib/email-status-format';
import { cn } from '../../lib/utils';
import { STATUS_TABS, type StatusTab } from './email-status-styles';

const SEARCH_DELAY = 300;
// 16px text on phones keeps iOS from zooming in on a focused field.
const CONTROL =
  'h-10 w-full rounded-xl border border-[#EAE6F2] bg-white text-base text-[#1B1638] hover:border-[#CFC8DE] sm:text-[13px]';

export function EmailStatusToolbar({
  status,
  category,
  search,
  queued,
  onStatus,
  onCategory,
  onSearch,
}: {
  status: StatusTab;
  category: EmailCategory | '';
  search: string;
  queued: number | undefined;
  onStatus: (status: StatusTab) => void;
  onCategory: (category: EmailCategory | '') => void;
  /** Runs shortly after typing stops. The API filters; nothing is filtered in the browser. */
  onSearch: (search: string) => void;
}) {
  const [text, setText] = useState(search);
  // Follow a reset from outside.
  const [seen, setSeen] = useState(search);
  if (seen !== search) {
    setSeen(search);
    if (text.trim() !== search) setText(search);
  }
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(onSearch);
  useEffect(() => {
    latest.current = onSearch;
  });
  useEffect(() => {
    if (text.trim() === search) return;
    const timer = window.setTimeout(() => latest.current(text.trim()), SEARCH_DELAY);
    return () => window.clearTimeout(timer);
  }, [text, search]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="group"
        aria-label="Delivery status"
        className="flex w-full overflow-x-auto rounded-xl bg-[#F3F0F8] p-1 [scrollbar-width:none] min-[1200px]:w-auto"
      >
        {STATUS_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={status === tab}
            onClick={() => onStatus(tab)}
            className={cn(
              'inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[13px] leading-4 font-medium whitespace-nowrap transition-colors focus-visible:-outline-offset-2 pointer-coarse:min-h-11',
              status === tab
                ? 'bg-white text-[#1B1638] shadow-sm'
                : 'text-[#1B1638]/75 hover:text-[#1B1638]',
            )}
          >
            {tab === 'all' ? 'All' : STATUS_LABELS[tab]}
            {tab === 'queued' && queued !== undefined && queued > 0 && (
              <span className="rounded-full bg-[#EDE9FE] px-1.5 text-[11px] leading-4 text-[#43309F] tabular-nums">
                {queued}
              </span>
            )}
          </button>
        ))}
      </div>
      <div role="search" className="relative min-w-0 flex-1 lg:min-w-40">
        <label htmlFor="email-status-search" className="sr-only">
          Search recipient or event
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-muted"
        />
        <input
          id="email-status-search"
          ref={input}
          value={text}
          maxLength={100}
          onChange={(event) => setText(event.target.value)}
          placeholder="Search recipient or event..."
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          className={cn(CONTROL, 'pr-10 pl-9 placeholder:text-muted')}
        />
        {text && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setText('');
              onSearch('');
              input.current?.focus();
            }}
            className="absolute top-0 right-0 inline-flex h-10 w-10 items-center justify-center rounded-xl text-muted hover:text-[#43309F]"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
      <select
        aria-label="Category"
        value={category}
        onChange={(event) => onCategory(event.target.value as EmailCategory | '')}
        className={cn(CONTROL, 'w-28! px-2.5 sm:w-40!')}
      >
        <option value="">Category</option>
        {Object.entries(EMAIL_CATEGORIES).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}
