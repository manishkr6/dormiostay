import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  Building2,
  Camera,
  ChevronDown,
  DoorOpen,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { Link } from 'react-router';
import { formatRupees, type OwnerPropertyDetail } from '../../../lib/properties-api';
import { cloudinaryDisplayUrl } from '../../../lib/property-detail-api';
import { cn } from '../../../lib/utils';
import {
  getPropertyMetrics,
  summarizeRoomTypes,
  type PortfolioSummary,
} from './property-stats';

type OpenPanel = 'rooms' | 'photos' | null;

const CARD_BASE =
  'group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border p-3.5 pt-4 text-left shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(35,30,92,0.12)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-12px_rgba(35,30,92,0.2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none sm:p-4 sm:pt-4.5';

function MiniCover({ url, alt }: { url: string | null; alt: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || failedUrl === url) {
    return (
      <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded-lg bg-[#EFEAFE] text-[#5B3FF6]">
        <Building2 className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  return (
    <img
      src={cloudinaryDisplayUrl(url, 160)}
      alt={alt}
      loading="lazy"
      onError={() => setFailedUrl(url)}
      className="h-10 w-14 shrink-0 rounded-lg object-cover"
    />
  );
}

export function PortfolioKpiStrip({
  properties,
  summary,
  isAllFilterActive,
  onShowAll,
}: {
  properties: OwnerPropertyDetail[];
  summary: PortfolioSummary;
  isAllFilterActive: boolean;
  onShowAll: () => void;
}) {
  const [openPanel, setOpenPanel] = useState<OpenPanel>(null);

  useEffect(() => {
    if (!openPanel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenPanel(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openPanel]);

  const openRatioPct =
    summary.totalBeds > 0 ? Math.min(100, (summary.openBeds / summary.totalBeds) * 100) : 0;
  const roomBreakdown = summarizeRoomTypes(properties);

  const togglePanel = (panel: 'rooms' | 'photos') => {
    setOpenPanel((current) => (current === panel ? null : panel));
  };

  return (
    <section aria-label="Portfolio metrics" className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {/* Card 1: Total listings (click to reset filters & jump to list) */}
        <button
          type="button"
          onClick={() => {
            setOpenPanel(null);
            onShowAll();
          }}
          title={`${summary.drafts} drafts · ${summary.inReview} in review · ${summary.live} live`}
          aria-pressed={isAllFilterActive && openPanel === null}
          className={cn(
            CARD_BASE,
            'border-[#D8E1FB] bg-gradient-to-br from-[#F6F8FF] via-[#F9FAFF] to-[#EEF2FF] hover:border-[#93B0F8]',
            isAllFilterActive && openPanel === null && 'ring-1 ring-[#93B0F8]/70',
          )}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#3B82F6] via-[#6366F1] to-[#4F46E5]"
          />
          <div className="flex w-full items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#475569]">Total listings</p>
              <p className="mt-1.5 font-sans! text-[26px]! font-bold leading-none tabular-nums tracking-tight text-[#354AB8]">
                {summary.total}
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#3B82F6] to-[#4F46E5] text-white shadow-[0_6px_14px_-6px_rgba(59,130,246,0.65)] transition-transform duration-200 motion-safe:group-hover:scale-105">
              <Building2 className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>

          <div className="mt-3 flex w-full items-end justify-between gap-2">
            <span
              className={cn(
                'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold',
                summary.live > 0
                  ? 'bg-[#DCFCE7] text-[#047857]'
                  : 'bg-[#E2E8F0] text-[#475569]',
              )}
            >
              {summary.livePct}% live
            </span>
            {summary.total > 0 ? (
              <div
                role="img"
                aria-label={`${summary.drafts} drafts, ${summary.inReview} in review, ${summary.live} live`}
                className="flex h-7 items-end gap-1"
              >
                {[
                  { count: summary.drafts, color: 'bg-[#94A3B8]' },
                  { count: summary.inReview, color: 'bg-[#F59E0B]' },
                  { count: summary.live, color: 'bg-[#354AB8]' },
                ].map((bar, idx) => (
                  <span
                    key={idx}
                    className={cn(
                      'w-2 rounded-t-[3px] transition-all duration-200 motion-safe:group-hover:brightness-110',
                      bar.color,
                    )}
                    style={{
                      height: `${Math.max(18, Math.round((bar.count / summary.total) * 100))}%`,
                      opacity: bar.count > 0 ? 1 : 0.25,
                    }}
                  />
                ))}
              </div>
            ) : null}
          </div>
        </button>

        {/* Card 2: Open beds (navigates to Availability console) */}
        <Link
          to="/owner/availability"
          aria-label={`Open beds: ${summary.openBeds} of ${summary.totalBeds} total. Manage availability.`}
          className={cn(
            CARD_BASE,
            'border-[#A7F3D0] bg-gradient-to-br from-[#F1FDF8] via-[#F5FEFA] to-[#E6FBF3] hover:border-[#34D399]',
          )}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#10B981] via-[#14B8A6] to-[#0D9488]"
          />
          <div className="w-full">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium text-[#065F46]">Open beds</p>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#10B981] to-[#0D9488] text-white shadow-[0_6px_14px_-6px_rgba(16,185,129,0.6)] transition-transform duration-200 motion-safe:group-hover:scale-105">
                <BedDouble className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1 gap-y-0.5 font-sans! text-[26px]! font-bold leading-none tabular-nums tracking-tight text-[#0F766E]">
              <span className="whitespace-nowrap">{summary.openBeds}</span>
              <span className="whitespace-nowrap font-sans text-[11.5px] font-medium text-[#475569] sm:text-xs">
                / {summary.totalBeds} total
              </span>
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] sm:text-[11.5px]">
              <span className="whitespace-nowrap font-medium tabular-nums text-[#475569]">
                {summary.totalBeds > 0
                  ? `${Math.max(0, summary.totalBeds - summary.openBeds)} occupied`
                  : 'No beds yet'}
              </span>
              <span className="hidden items-center gap-0.5 font-semibold text-[#0F766E] opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 sm:inline-flex">
                Manage
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </div>
          </div>
          <div
            aria-hidden="true"
            className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#D1FAE5]"
          >
            <div
              className="h-full rounded-full bg-[#1E9E89] transition-all duration-500 group-hover:bg-[#0D9488]"
              style={{ width: `${openRatioPct}%` }}
            />
          </div>
        </Link>

        {/* Card 3: Room types (toggles interactive breakdown drawer) */}
        <button
          type="button"
          aria-expanded={openPanel === 'rooms'}
          aria-controls="portfolio-kpi-panel-rooms"
          onClick={() => togglePanel('rooms')}
          className={cn(
            CARD_BASE,
            'border-[#FDE68A] bg-gradient-to-br from-[#FFFDF2] via-[#FFFBEB] to-[#FEF3C7]/60 hover:border-[#FBBF24]',
            openPanel === 'rooms' && 'border-[#F59E0B] ring-2 ring-[#F59E0B]/30',
          )}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#F59E0B] via-[#FB923C] to-[#D97706]"
          />
          <div className="w-full">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium text-[#92400E]">Room types</p>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white shadow-[0_6px_14px_-6px_rgba(217,119,6,0.6)] transition-transform duration-200 motion-safe:group-hover:scale-105">
                <DoorOpen className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-1.5 font-sans! text-[23px]! font-bold leading-none tabular-nums tracking-tight text-[#B45309] sm:text-[25px]!">
              {summary.roomTypes} {summary.roomTypes === 1 ? 'type' : 'types'}
            </p>
          </div>
          <div className="mt-2.5 flex w-full items-end justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <p className="truncate text-[11.5px] font-medium text-[#78350F]">
                {summary.sharingSummary}
              </p>
              <p className="text-[11px] font-semibold text-[#B45309]">
                {summary.verifiedCount > 0
                  ? `${summary.verifiedCount} verified`
                  : 'Across active listings'}
              </p>
            </div>
            <ChevronDown
              className={cn(
                'h-4 w-4 shrink-0 self-end text-[#B45309] transition-transform duration-200',
                openPanel === 'rooms' && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </div>
        </button>

        {/* Card 4: Photos uploaded (toggles interactive cover coverage drawer) */}
        <button
          type="button"
          aria-expanded={openPanel === 'photos'}
          aria-controls="portfolio-kpi-panel-photos"
          onClick={() => togglePanel('photos')}
          className={cn(
            CARD_BASE,
            'border-[#DDD6FE] bg-gradient-to-br from-[#F8F5FF] via-[#FAF8FF] to-[#EFEAFE] hover:border-[#A78BFA]',
            openPanel === 'photos' && 'border-[#7C3AED] ring-2 ring-[#7C3AED]/25',
          )}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#7C3AED] via-[#6D4AFF] to-[#EC4899]"
          />
          <div className="w-full">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium text-[#5B21B6]">Photos uploaded</p>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#7C3AED] to-[#EC4899] text-white shadow-[0_6px_14px_-6px_rgba(124,58,237,0.55)] transition-transform duration-200 motion-safe:group-hover:scale-105">
                <ImageIcon className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-1.5 font-sans! text-[23px]! font-bold leading-none tabular-nums tracking-tight text-[#6D28D9] sm:text-[25px]!">
              {summary.totalPhotos} {summary.totalPhotos === 1 ? 'photo' : 'photos'}
            </p>
          </div>
          <div className="mt-2.5 flex w-full items-center justify-between gap-2">
            <span
              className={cn(
                'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold',
                summary.coversActive > 0
                  ? 'bg-[#DCFCE7] text-[#047857]'
                  : 'bg-[#EDE9FE] text-[#5B21B6]',
              )}
            >
              {summary.total > 0 && summary.coversActive === summary.total
                ? 'All covers active'
                : `${summary.coversActive} of ${summary.total} covers`}
            </span>
            <ChevronDown
              className={cn(
                'h-4 w-4 shrink-0 self-center text-[#6D28D9] transition-transform duration-200',
                openPanel === 'photos' && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </div>
        </button>
      </div>

      {/* Expandable Room Types Breakdown Panel */}
      {openPanel === 'rooms' ? (
        <div
          id="portfolio-kpi-panel-rooms"
          className="rounded-2xl border border-[#FDE68A] bg-[#FFFDF5] p-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-heading text-base font-semibold text-[#78350F]">
                Room types breakdown
              </h3>
              <p className="text-xs text-[#92400E]">
                Live bed counts and rent range across your active rooms.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              aria-label="Close room types breakdown"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#92400E] hover:bg-[#FEF3C7]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {roomBreakdown.length === 0 ? (
            <p className="mt-3 text-sm text-[#78350F]">
              No active room configurations yet. Open a property to add rooms and pricing.
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {roomBreakdown.map((item) => (
                <div
                  key={item.sharingType}
                  className="rounded-xl border border-[#FDE68A]/80 bg-white p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#231E5C]">
                      {item.label} sharing
                    </span>
                    <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10.5px] font-semibold text-[#92400E]">
                      {item.count} {item.count === 1 ? 'room' : 'rooms'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#475569]">
                    <span className="font-semibold text-[#0F766E]">{item.openBeds}</span> of{' '}
                    {item.totalBeds} beds open
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-[#231E5C]">
                    {item.minRent === item.maxRent
                      ? `${formatRupees(item.minRent)}/mo`
                      : `${formatRupees(item.minRent)} – ${formatRupees(item.maxRent)}/mo`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Expandable Photo Coverage Panel */}
      {openPanel === 'photos' ? (
        <div
          id="portfolio-kpi-panel-photos"
          className="rounded-2xl border border-[#DDD6FE] bg-[#FAF8FF] p-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-heading text-base font-semibold text-[#3B0764]">
                Photo & cover coverage
              </h3>
              <p className="text-xs text-[#5B21B6]">
                Review uploaded photos and jump straight into any listing to manage images.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              aria-label="Close photo coverage panel"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5B21B6] hover:bg-[#EFEAFE]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {properties.length === 0 ? (
            <p className="mt-3 text-sm text-[#5B21B6]">
              No listings yet. Create a property to upload photos.
            </p>
          ) : (
            <ul className="mt-3 grid grid-cols-1 gap-2.5 min-[768px]:grid-cols-2">
              {properties.map((prop) => {
                const metrics = getPropertyMetrics(prop);
                return (
                  <li
                    key={prop.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E0FA] bg-white p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <MiniCover
                        url={metrics.coverImage?.url ?? null}
                        alt={metrics.coverImage?.alt_text || prop.name}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#231E5C]">{prop.name}</p>
                        <p className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
                          <Camera className="h-3 w-3 shrink-0 text-[#6D28D9]" aria-hidden="true" />
                          <span>
                            {metrics.activeImages}{' '}
                            {metrics.activeImages === 1 ? 'photo' : 'photos'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              metrics.coverImage
                                ? 'font-medium text-[#047857]'
                                : 'font-medium text-[#B45309]'
                            }
                          >
                            {metrics.coverImage ? 'Cover active' : 'Needs cover'}
                          </span>
                        </p>
                      </div>
                    </div>
                    <Link
                      to={`/owner/properties/${prop.id}/edit`}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-[#DDD6FE] bg-[#F3F1FE] px-2.5 text-[11px] font-semibold text-[#5B21B6] transition-colors hover:bg-[#5B3FF6] hover:text-white"
                    >
                      Manage
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
