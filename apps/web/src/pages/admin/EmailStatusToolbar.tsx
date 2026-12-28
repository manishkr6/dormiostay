import { ArrowDownWideNarrow } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SelectMenu } from '../../components/ui/select-menu';
import { EMAIL_CATEGORIES, type EmailCategory } from '../../lib/email-status-api';
import { PageFilter } from './queue-parts';

const SEARCH_DELAY = 300;
/** The API refuses a longer text. */
const SEARCH_MAX = 100;
const CATEGORIES = [
  { value: 'all' as const, label: 'All' },
  ...Object.entries(EMAIL_CATEGORIES).map(([value, label]) => ({
    value: value as EmailCategory,
    label,
  })),
];

export function EmailStatusToolbar({
  category,
  search,
  onCategory,
  onSearch,
}: {
  category: EmailCategory | '';
  search: string;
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
  const box = useRef<HTMLDivElement>(null);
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
      <div ref={box} role="search" className="min-w-0 flex-[1_1_220px]">
        <PageFilter
          by="recipient or event"
          label="Search recipient or event..."
          clearLabel="Clear search"
          value={text}
          onChange={(next) => {
            setText(next.slice(0, SEARCH_MAX));
            if (next) return;
            onSearch('');
            // The clear button is gone now.
            box.current?.querySelector('input')?.focus();
          }}
        />
      </div>
      <SelectMenu
        label="Filter by category"
        prefix="Category"
        value={category || 'all'}
        options={CATEGORIES}
        onChange={(value) => onCategory(value === 'all' ? '' : value)}
      />
      {/* The API has one order, so there is nothing to choose. */}
      <span className="inline-flex h-10 items-center gap-1.5 px-1 text-xs leading-4 font-medium text-console-muted">
        <ArrowDownWideNarrow aria-hidden="true" className="h-4 w-4" />
        Newest first
      </span>
    </div>
  );
}
