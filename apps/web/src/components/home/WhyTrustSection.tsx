import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ShieldCheck, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { CampusCard, CostCard, ListingReviewCard, PrivacyCard, VisitCard } from './trust/cards';
import { FOCUS_RING, SegmentTabs, type Audience, type AudienceCopy } from './trust/parts';

const AUDIENCES = [
  { value: 'students', label: 'For Students' },
  { value: 'owners', label: 'For Owners' },
] as const;

const SUBTITLES: AudienceCopy = {
  students: 'Know the room, the full cost and the area before you ask for a visit.',
  owners:
    'Reach serious students near Sikkim’s campuses with a reviewed listing, clear terms and direct visit requests. Zero brokerage.',
};

const TOAST_TEXT: AudienceCopy = {
  students:
    'On a real listing you ask the owner directly, with no brokerage. They accept, decline or suggest another time.',
  owners:
    'Students ask you directly from your listing, with no brokerage. You accept, decline or suggest another time.',
};

const TOAST_MS = 4500;

export function WhyTrustSection() {
  const [audience, setAudience] = useState<Audience>('students');
  // Each preview gets a new number, so pressing the button again restarts the timer.
  const [toast, setToast] = useState<number | null>(null);

  useEffect(() => {
    if (toast === null) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <section
      id="dormiostay-standard"
      aria-labelledby="standard-heading"
      className="border-y border-[#E7E5F0] bg-[#F8F7FB] py-10 sm:py-14 lg:py-16"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-4 max-w-3xl text-center sm:mb-5 lg:max-w-none">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD6FE] bg-white px-3 py-1.5 text-[11px] font-semibold uppercase leading-none tracking-[0.12em] text-[#4C2FD9]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            THE DORMIOSTAY STANDARD
          </p>
          <h2
            id="standard-heading"
            className="mt-3 font-heading text-[30px]! font-semibold leading-[1.15]! tracking-tight text-balance text-[#1E1B4B] max-[359px]:text-[26px]! sm:text-[42px]! sm:leading-[1.15]!"
          >
            Why Students &amp; Owners{' '}
            <span className="italic text-[#6D4AFF]">Trust DormioStay</span>
          </h2>
          <p className="mx-auto mt-2 max-w-xl lg:max-w-none! text-[15px] leading-relaxed text-balance text-[#475569] sm:text-base">
            {SUBTITLES[audience]}
          </p>
        </div>

        <SegmentTabs
          label="Who is reading"
          size="lg"
          value={audience}
          onChange={setAudience}
          options={AUDIENCES}
        >
          <div className="mt-6 grid grid-cols-1 gap-4 sm:mt-9 sm:gap-6 md:grid-cols-2 lg:mt-6 lg:grid-cols-12">
            <ListingReviewCard audience={audience} />
            <CostCard audience={audience} />
            <CampusCard audience={audience} />
            <PrivacyCard audience={audience} />
            <VisitCard audience={audience} onPreview={() => setToast((n) => (n ?? 0) + 1)} />
          </div>
        </SegmentTabs>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 sm:mt-8">
          <p className="inline-flex max-w-full items-center gap-2.5 rounded-full border border-[#E7E5F0] bg-white px-5 py-2.5 text-center text-[13px] font-semibold leading-snug text-[#1E1B4B] shadow-[0_4px_24px_-8px_rgba(24,18,43,0.1)]">
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
              <span className="absolute inset-0 rounded-full bg-[#10B981] opacity-60 motion-safe:animate-ping" />
              <span className="relative h-2 w-2 rounded-full bg-[#10B981]" />
            </span>
            Reviewed Student Stays Across Sikkim · Direct Owner Listings
          </p>
          {audience === 'owners' && (
            <Link
              to="/for-owners"
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-[#5B38F5] hover:text-[#4C2FD9] hover:underline',
                FOCUS_RING,
              )}
            >
              List Your Property
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {/* The live region stays mounted, so screen readers announce the text when it appears. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4"
      >
        {toast !== null && (
          <div className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border border-[#E7E5F0] bg-white p-4 text-left shadow-[0_16px_48px_rgba(15,23,42,0.2)] motion-safe:animate-featured-fade">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#1E1B4B]">
                Sample Preview — No Request Sent
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-[#475569]">
                {TOAST_TEXT[audience]}
              </p>
            </div>
            <button
              type="button"
              aria-label="Dismiss preview message"
              onClick={() => setToast(null)}
              className={cn(
                'flex h-9 min-h-0 w-9 shrink-0 items-center justify-center rounded-full bg-[#F4F3F8] text-[#334155] transition-colors hover:bg-[#EAE7F5]',
                FOCUS_RING,
              )}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
