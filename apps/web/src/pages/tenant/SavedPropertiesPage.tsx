import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { HeartOff, Trash2 } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { PublicPropertyCard } from '../../components/property/PublicPropertyCard';
import { PropertyCardSkeleton } from '../../components/property/PropertyCardSkeleton';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { useSavedProperties } from '../../lib/saved-properties-store';
import { SAVED_PROPERTY_LIMIT, type SavedPropertyEntry } from '../../lib/saved-properties-api';

const savedDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

function formatSavedDate(iso: string): string {
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? 'recently' : savedDate.format(ts);
}

function UnavailableSavedCard({
  entry,
  onRemove,
  pending,
}: {
  entry: SavedPropertyEntry;
  onRemove: () => void;
  pending: boolean;
}) {
  const when = formatSavedDate(entry.saved_at);
  return (
    <article
      className="flex h-full flex-col justify-between gap-4 rounded-2xl border border-dashed border-border bg-surface-muted p-5"
      aria-label="Saved property no longer available"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-muted">
          <HeartOff className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h3 className="font-heading text-base font-bold text-primary-950">No longer available</h3>
          <p className="mt-1 text-sm text-muted">
            This stay was removed or is not listed right now. You saved it on {when}.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onRemove}
        disabled={pending}
        aria-label={`Remove the unavailable property you saved on ${when}`}
        className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-full border border-border bg-surface px-4 text-sm font-semibold text-primary-900 transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
        Remove
      </button>
    </article>
  );
}

export function SavedPropertiesPage() {
  const saved = useSavedProperties();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [announcement, setAnnouncement] = useState('');

  const list = saved?.list;
  const entries = useMemo(
    () => (list?.data?.items ?? []).filter((entry) => saved?.isSaved(entry.property_id) ?? false),
    [list?.data, saved],
  );

  // When a saved entry disappears while it had focus (Remove or un-saving its heart), keep
  // keyboard and screen-reader users oriented instead of dropping focus to the page body.
  const previousCount = useRef(entries.length);
  useEffect(() => {
    const removed = entries.length < previousCount.current;
    previousCount.current = entries.length;
    if (!removed) return;
    setAnnouncement('Removed from your saved properties.');
    if (typeof document !== 'undefined' && document.activeElement === document.body) {
      headingRef.current?.focus();
    }
  }, [entries.length]);

  const total = entries.length;
  const atLimit = total >= SAVED_PROPERTY_LIMIT;

  let body;
  if (!saved || !list || list.status === 'idle' || list.status === 'loading') {
    body = (
      <div role="status" aria-live="polite">
        <span className="sr-only">Loading your saved properties…</span>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <PropertyCardSkeleton key={i} className={i > 0 ? 'hidden sm:flex' : ''} />
          ))}
        </div>
      </div>
    );
  } else if (list.status === 'error') {
    body = (
      <ErrorState
        title="Your saved properties couldn’t load"
        description="Check your connection and try again. Nothing in your saved list has changed."
        onRetry={list.refetch}
      />
    );
  } else if (total === 0) {
    body = (
      <EmptyState
        title="No saved properties yet"
        description="Tap the heart on any stay to keep it here while you compare options."
        action={
          <Link
            to="/search"
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary-600 px-5 text-sm font-semibold text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
          >
            Browse stays
          </Link>
        }
      />
    );
  } else {
    body = (
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label="Saved properties">
        {entries.map((entry) => (
          <li key={entry.property_id} className="flex">
            {entry.available && entry.property ? (
              <PublicPropertyCard item={entry.property} headingLevel="h2" className="w-full" />
            ) : (
              <UnavailableSavedCard
                entry={entry}
                pending={saved.isPending(entry.property_id)}
                onRemove={() => saved.remove({ id: entry.property_id, name: null })}
              />
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-labelledby="saved-heading" className="mx-auto w-full max-w-[1180px]">
      <PageHead title="Saved properties" description="Your saved DormioStay properties." noIndex />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1
            id="saved-heading"
            ref={headingRef}
            tabIndex={-1}
            className="font-heading text-3xl font-bold text-primary-950 focus:outline-none"
          >
            Saved properties
          </h1>
          {list?.status === 'success' && (
            <p className="mt-1 text-sm text-muted">
              {total === 1 ? '1 saved property' : `${total} saved properties`} · you can save up to{' '}
              {SAVED_PROPERTY_LIMIT}
            </p>
          )}
        </div>
        {list?.status === 'success' && list.isFetching && (
          <p className="text-xs text-muted" role="status">
            Updating…
          </p>
        )}
      </div>
      {atLimit && list?.status === 'success' && (
        <p
          role="note"
          className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          You’ve reached the limit of {SAVED_PROPERTY_LIMIT} saved properties. Remove one to save
          another.
        </p>
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      {body}
    </section>
  );
}
