import { useEffect, useId, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { LEGAL_DOCUMENTS } from '../../../../legal-content';
import { PageHead } from '../../components/seo/PageHead';
import { ReportsInsights } from '../../components/reports/ReportsInsights';
import {
  computeReportMetrics,
  formatReportDateOnly,
  formatShortCaseRef,
  isUnderReviewStatus,
  matchesReportFilter,
  matchesReportQuery,
  reportCategoryLabel,
  type ReportFilter,
} from '../../components/reports/report-metrics';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { useOptionalAuth } from '../../lib/auth-store';
import {
  formatReportTime,
  listOwnReports,
  REPORT_REASON_LABELS,
  REPORT_STATUS_LABELS,
  type OwnReport,
} from '../../lib/reports-api';
import { cn } from '../../lib/utils';

const PAGE_SIZE = 20;
type SortOrder = 'newest' | 'oldest';

/** The caller's own reports and their status (T-32), shared by Tenants and Owners. */
export function ReportsPage() {
  const auth = useOptionalAuth();
  const userId = auth?.user?.id;
  const role = auth?.user?.role;
  return <OwnReports key={userId} userId={userId} role={role} />;
}

function SparklineSvg({ values }: { values: number[] }) {
  const gradId = useId();
  const max = Math.max(1, ...values);
  const w = 72;
  const h = 30;
  const pad = 3;
  const coords = values.map((val, idx) => ({
    x: values.length > 1 ? pad + (idx / (values.length - 1)) * (w - pad * 2) : w / 2,
    y: h - pad - (val / max) * (h - pad * 2),
  }));
  const pts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const area =
    coords.length > 1
      ? `M${coords[0]!.x.toFixed(1)},${h - pad} L${coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' L')} L${coords[coords.length - 1]!.x.toFixed(1)},${h - pad} Z`
      : '';
  const last = coords[coords.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-7 w-16 shrink-0" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {area ? <path d={area} fill={`url(#${gradId})`} /> : null}
      <polyline
        points={pts}
        stroke="#4F46E5"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {last ? <circle cx={last.x} cy={last.y} r="2.8" fill="#4F46E5" /> : null}
    </svg>
  );
}

function DonutSvg({ ratio }: { ratio: number }) {
  const r = 13;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, ratio));
  const offset = c * (1 - clamped);
  const pct = Math.round(clamped * 100);
  return (
    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center" aria-hidden="true">
      <svg viewBox="0 0 34 34" className="h-9 w-9 -rotate-90">
        <circle cx="17" cy="17" r={r} fill="none" stroke="#FDE68A" strokeWidth="4" />
        {clamped > 0 ? (
          <circle
            cx="17"
            cy="17"
            r={r}
            fill="none"
            stroke="#D97706"
            strokeWidth="4"
            strokeDasharray={c}
            strokeDashoffset={offset}
            strokeLinecap="round"
          />
        ) : null}
      </svg>
      <span className="absolute text-[9px] font-bold tabular-nums text-[#92400E]">{pct}%</span>
    </div>
  );
}

function MiniBarsSvg({ counts }: { counts: [number, number, number, number] }) {
  const max = Math.max(1, ...counts);
  const meta = [
    { label: 'Pending', color: '#CBD5E1' },
    { label: 'Investigating', color: '#F59E0B' },
    { label: 'Archived', color: '#94A3B8' },
    { label: 'Resolved', color: '#10B981' },
  ];
  return (
    <div className="flex h-7 items-end gap-1" aria-hidden="true">
      {counts.map((count, idx) => (
        <span
          key={idx}
          title={`${meta[idx]!.label}: ${count}`}
          className="w-2 rounded-t-[3px] transition-all duration-200 group-hover:brightness-105"
          style={{
            backgroundColor: meta[idx]!.color,
            height: `${Math.max(22, Math.round((count / max) * 100))}%`,
            opacity: count > 0 ? 1 : 0.3,
          }}
        />
      ))}
    </div>
  );
}

function statusPillClasses(status: OwnReport['status']): string {
  if (status === 'resolved') return 'bg-[#DCFCE7] text-[#047857]';
  if (status === 'dismissed') return 'bg-[#F1F5F9] text-[#475569]';
  if (status === 'action_required') return 'bg-[#FEE2E2] text-[#991B1B]';
  return 'bg-[#FEF3C7] text-[#92400E]';
}

function statusBannerMeta(report: OwnReport): {
  classes: string;
  dot: string;
  text: string;
} {
  if (report.status === 'resolved') {
    return {
      classes: 'border-[#C7D2FE] bg-[#EEF2FF] text-[#312E81]',
      dot: 'text-[#312E81]',
      text: `Status: Case resolved on ${formatReportDateOnly(report.updated_at)}. Specific moderation actions remain private.`,
    };
  }
  if (report.status === 'dismissed') {
    return {
      classes: 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]',
      dot: 'text-[#64748B]',
      text: `Status: Case closed on ${formatReportDateOnly(report.updated_at)}. Specific moderation actions remain private.`,
    };
  }
  if (report.status === 'action_required') {
    return {
      classes: 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]',
      dot: 'text-[#DC2626]',
      text: 'Status: Follow-up flagged with DormioStay Trust & Safety. Review in progress.',
    };
  }
  return {
    classes: 'border-[#FCD34D] bg-[#FFFBEB] text-[#92400E]',
    dot: 'text-[#D97706]',
    text: 'Status: Assigned to DormioStay Trust & Safety team. Review in progress.',
  };
}

function OwnReports({
  userId,
  role,
}: {
  userId: string | undefined;
  role: 'owner' | 'tenant' | 'admin' | undefined;
}) {
  const isOwner = role === 'owner';
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<ReportFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [fileModalOpen, setFileModalOpen] = useState(false);
  const [showInsights, setShowInsights] = useState(true);
  const [nowMs] = useState(() => Date.now());

  const query = useQuery({
    queryKey: ['reports', userId, page],
    queryFn: ({ signal }) => listOwnReports({ limit: PAGE_SIZE, offset: page * PAGE_SIZE }, signal),
    enabled: Boolean(userId),
    refetchOnMount: 'always',
  });

  useEffect(() => {
    if (!fileModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFileModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fileModalOpen]);

  const items = useMemo(() => query.data?.items ?? [], [query.data?.items]);
  const serverTotal = query.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(serverTotal / PAGE_SIZE));

  const metrics = useMemo(() => computeReportMetrics(items, serverTotal), [items, serverTotal]);

  const visibleReports = useMemo(() => {
    const filtered = items.filter(
      (report) => matchesReportFilter(report, filter) && matchesReportQuery(report, searchQuery),
    );
    return [...filtered].sort((a, b) => {
      const ta = Date.parse(a.created_at) || 0;
      const tb = Date.parse(b.created_at) || 0;
      return sortOrder === 'newest' ? tb - ta : ta - tb;
    });
  }, [items, filter, searchQuery, sortOrder]);

  const filterTabs: { id: ReportFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All reports', count: items.length },
    { id: 'under_review', label: 'Under review', count: metrics.underReview },
    { id: 'resolved', label: 'Resolved', count: metrics.resolved },
    { id: 'archived', label: 'Archived', count: metrics.archived },
  ];

  const hasActiveFilters = filter !== 'all' || searchQuery.trim().length > 0;
  const donutRatio = metrics.total > 0 ? metrics.underReview / metrics.total : 0;

  return (
    <div className="w-full space-y-5">
      <PageHead
        title="My reports | DormioStay"
        description="Track the status of reports you have submitted on DormioStay."
      />

      {/* Header & Controls */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <nav aria-label="Breadcrumb" className="text-xs font-medium text-[#64748B]">
            <span>{isOwner ? 'Owner workspace' : 'My workspace'}</span>
            <span className="mx-1.5 text-[#94A3B8]" aria-hidden="true">
              /
            </span>
            <span className="text-[#231E5C]">Reports</span>
          </nav>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <h1 className="font-heading text-[28px]! font-semibold leading-9! text-[#231E5C] lg:text-[34px]! lg:leading-[40px]!">
              My reports
            </h1>
            {query.data ? (
              <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#ECEDF6] px-3 py-1 text-xs font-semibold text-[#2E3268]">
                {serverTotal} {serverTotal === 1 ? 'report' : 'reports'}
              </span>
            ) : null}
          </div>
          <p className="max-w-none text-sm text-[#475569]">
            We review every report internally. For privacy, we don’t share what action was taken.
          </p>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
          <button
            type="button"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DCD8EB] bg-white px-3.5 text-xs font-semibold text-[#231E5C] shadow-sm transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', query.isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setFileModalOpen(true)}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] px-4 text-xs font-semibold text-white shadow-[0_6px_16px_-6px_rgba(91,63,246,0.55)] transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[38px] sm:w-auto"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            File a report
          </button>
        </div>
      </header>

      {/* 4 KPI Metric Cards with Real Micro Charts */}
      <section
        aria-label="Reports summary"
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
      >
        {/* 1. Total reports */}
        <button
          type="button"
          onClick={() => {
            setFilter('all');
            setSearchQuery('');
          }}
          className="group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-[#DBEAFE] bg-gradient-to-b from-[#F5F9FF] via-white to-white p-4 pt-4.5 text-left shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(35,30,92,0.12)] transition-all hover:-translate-y-0.5 hover:border-[#93C5FD] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] motion-reduce:transform-none"
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#3B82F6] via-[#6366F1] to-[#4F46E5]"
          />
          <div className="flex w-full items-center justify-between gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#3B82F6] to-[#4F46E5] text-white shadow-[0_6px_14px_-6px_rgba(59,130,246,0.65)] transition-transform duration-200 motion-safe:group-hover:scale-105">
              <FileText className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#2563EB]">
              {metrics.avgTurnaroundLabel === '—' ? 'Active' : metrics.avgTurnaroundLabel}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-xs font-medium text-[#64748B]">Total reports</p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="font-heading text-2xl font-semibold leading-none tabular-nums text-[#231E5C]">
                {metrics.total}
              </p>
              <SparklineSvg values={metrics.sparklineHeights} />
            </div>
            <p className="mt-1.5 text-[11px] text-[#64748B]">Submitted cases</p>
          </div>
        </button>

        {/* 2. Under review */}
        <button
          type="button"
          onClick={() => setFilter('under_review')}
          className="group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-[#FDE68A] bg-gradient-to-b from-[#FFFBF0] via-[#FFFDF7] to-white p-4 pt-4.5 text-left shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(217,119,6,0.14)] transition-all hover:-translate-y-0.5 hover:border-[#FBBF24] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] motion-reduce:transform-none"
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#F59E0B] via-[#FB923C] to-[#D97706]"
          />
          <div className="flex w-full items-center justify-between gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white shadow-[0_6px_14px_-6px_rgba(217,119,6,0.6)] transition-transform duration-200 motion-safe:group-hover:scale-105">
              <AlertCircle className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <DonutSvg ratio={donutRatio} />
          </div>
          <div className="mt-3">
            <p className="text-xs font-medium text-[#92400E]">Under review</p>
            <p className="mt-1 font-heading text-2xl font-semibold leading-none tabular-nums text-[#B45309]">
              {metrics.underReview}
            </p>
            <p className="mt-1 text-[11px] text-[#92400E]/90">
              <span className="sm:hidden">Being reviewed</span>
              <span className="hidden sm:inline">Currently being reviewed</span>
            </p>
          </div>
        </button>

        {/* 3. Resolved */}
        <button
          type="button"
          onClick={() => setFilter('resolved')}
          className="group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-[#A7F3D0] bg-gradient-to-b from-[#F0FDF9] via-white to-white p-4 pt-4.5 text-left shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(16,185,129,0.12)] transition-all hover:-translate-y-0.5 hover:border-[#34D399] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E9E89] motion-reduce:transform-none"
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#10B981] via-[#14B8A6] to-[#0D9488]"
          />
          <div className="flex w-full items-center justify-between gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#10B981] to-[#0D9488] text-white shadow-[0_6px_14px_-6px_rgba(16,185,129,0.6)] transition-transform duration-200 motion-safe:group-hover:scale-105">
              <CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-3">
            <p className="text-xs font-medium text-[#64748B]">Resolved</p>
            <div className="mt-1 flex items-end justify-between gap-2">
              <p className="font-heading text-2xl font-semibold leading-none tabular-nums text-[#231E5C]">
                {metrics.resolved}
              </p>
              <MiniBarsSvg counts={metrics.statusBars} />
            </div>
            <p className="mt-1.5 text-[11px] text-[#64748B]">Closed &amp; completed</p>
          </div>
        </button>

        {/* 4. Response time (click to toggle interactive charts panel) */}
        <button
          type="button"
          aria-expanded={showInsights}
          onClick={() => setShowInsights((v) => !v)}
          className={cn(
            'group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-[#FBCFE8] bg-gradient-to-b from-[#FFF5F9] via-white to-white p-4 pt-4.5 text-left shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(244,63,94,0.12)] transition-all hover:-translate-y-0.5 hover:border-[#F472B6] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EC4899] motion-reduce:transform-none',
            showInsights && 'ring-1 ring-[#F472B6]/60',
          )}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#F43F5E] via-[#EC4899] to-[#8B5CF6]"
          />
          <div className="flex w-full items-center justify-between gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F43F5E] to-[#EC4899] text-white shadow-[0_6px_14px_-6px_rgba(244,63,94,0.55)] transition-transform duration-200 motion-safe:group-hover:scale-105">
              <Clock className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-full bg-[#FCE7F3] px-2 py-0.5 text-[10.5px] font-semibold text-[#BE185D]">
              <span className="sm:hidden">{showInsights ? 'Hide' : 'Charts'}</span>
              <span className="hidden sm:inline">
                {showInsights ? 'Hide charts' : 'View charts'}
              </span>
            </span>
          </div>
          <div className="mt-3 w-full">
            <p className="text-xs font-medium text-[#64748B]">Response time</p>
            <p className="mt-1 font-heading text-2xl font-semibold leading-none tabular-nums text-[#231E5C]">
              {metrics.avgTurnaroundLabel}
            </p>
            <div
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#FCE7F3]"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#F43F5E] via-[#EC4899] to-[#8B5CF6] transition-all duration-500"
                style={{
                  width: `${
                    metrics.closedWithDurationCount === 0
                      ? 0
                      : metrics.avgTurnaroundLabel.startsWith('<')
                        ? 18
                        : metrics.avgTurnaroundLabel.endsWith('h')
                          ? Math.min(
                              85,
                              Math.max(
                                20,
                                (parseInt(metrics.avgTurnaroundLabel.replace(/\D/g, ''), 10) / 72) *
                                  100,
                              ),
                            )
                          : Math.min(
                              100,
                              Math.max(
                                35,
                                (parseInt(metrics.avgTurnaroundLabel.replace(/\D/g, ''), 10) / 7) *
                                  100,
                              ),
                            )
                  }%`,
                }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-[#64748B]">
              {metrics.closedWithDurationCount > 0
                ? 'Avg closed case duration'
                : 'No closed cases yet'}
            </p>
          </div>
        </button>
      </section>

      {/* Interactive Reports Analytics Strip */}
      {showInsights && items.length > 0 ? (
        <ReportsInsights
          items={items}
          metrics={metrics}
          activeFilter={filter}
          onSelectFilter={(next) => {
            setFilter(next);
            setExpandedId(null);
          }}
          nowMs={nowMs}
        />
      ) : null}

      {/* Filter, Search & Sort Toolbar */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="relative min-w-0">
          <div
            role="tablist"
            aria-label="Filter reports"
            className="flex flex-nowrap gap-2 overflow-x-auto pb-1 pr-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden xl:pb-0 xl:pr-0"
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              const shortLabel =
                tab.id === 'all' ? 'All' : tab.id === 'under_review' ? 'Review' : tab.label;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-label={`${tab.label} (${tab.count})`}
                  aria-selected={active}
                  onClick={() => {
                    setFilter(tab.id);
                    setExpandedId(null);
                  }}
                  className={cn(
                    'inline-flex min-h-[38px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:px-3.5',
                    active
                      ? 'border-[#312E81] bg-[#312E81] text-white shadow-sm'
                      : 'border-[#E3DFEF] bg-white text-[#334155] hover:border-[#C7D2FE]',
                  )}
                >
                  <span className="sm:hidden">{shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>{' '}
                  <span className={active ? 'text-[#C7D2FE]' : 'text-[#64748B]'}>
                    <span className="sm:hidden">{tab.count}</span>
                    <span className="hidden sm:inline">({tab.count})</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#F4F3FA] to-transparent sm:hidden"
          />
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-initial">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search reports..."
              aria-label="Search reports by date, visitor, or property"
              className={cn(
                'h-10 w-full rounded-xl border border-[#DCD8EB] bg-white pl-9 text-base text-[#231E5C] placeholder:text-[#76728A] transition-colors focus:border-[#5B3FF6] focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/20 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden sm:text-sm',
                searchQuery ? 'pr-9' : 'pr-3',
              )}
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F1FE] hover:text-[#231E5C]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <label className="inline-flex h-10 shrink-0 items-center justify-between gap-2 rounded-xl border border-[#DCD8EB] bg-white px-3 text-xs font-medium text-[#475569] shadow-sm focus-within:border-[#5B3FF6] focus-within:ring-2 focus-within:ring-[#5B3FF6]/20 sm:justify-start">
            <span className="whitespace-nowrap">Sort by:</span>
            <select
              aria-label="Sort reports"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              className="bg-transparent font-semibold text-[#231E5C] focus:outline-none"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
            </select>
          </label>
        </div>
      </div>

      {/* Reports Feed */}
      {query.isError && !query.data ? (
        <ErrorState
          title="Couldn’t load your reports"
          description="Check your connection and try again."
          onRetry={() => void query.refetch()}
        />
      ) : !query.data ? (
        <div className="space-y-3">
          <Skeleton label="Loading your reports" className="h-36 w-full rounded-2xl" />
          <Skeleton label="Loading more of your reports" className="h-36 w-full rounded-2xl" />
        </div>
      ) : items.length === 0 && page === 0 ? (
        <div className="rounded-2xl border border-[#E3DFEF] bg-white p-8 shadow-sm">
          <EmptyState
            title="No reports yet"
            description="You can report a listing from its page, or a person from one of your visits."
            action={null}
          />
        </div>
      ) : visibleReports.length === 0 ? (
        <div className="rounded-2xl border border-[#E3DFEF] bg-white p-8 text-center shadow-sm">
          <p className="font-heading text-lg font-semibold text-[#231E5C]">
            No reports match your filters
          </p>
          <p className="mx-auto mt-1 text-sm text-[#64748B]">
            Try another status tab or clear your search term.
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setFilter('all');
                setSearchQuery('');
              }}
              className="mt-4 inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#DCD8EB] bg-[#F8F7FD] px-4 text-xs font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#EFEAFE]"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <ul className="space-y-4">
            {visibleReports.map((report) => {
              const banner = statusBannerMeta(report);
              const isOpen = isUnderReviewStatus(report.status);
              const expanded = expandedId === report.id;
              return (
                <li
                  key={report.id}
                  className={cn(
                    'rounded-2xl border border-[#E3DFEF] border-l-4 bg-white p-4 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(35,30,92,0.12)] transition-all hover:border-[#C7D2FE] hover:shadow-md sm:p-5',
                    report.status === 'resolved'
                      ? 'border-l-[#10B981]'
                      : report.status === 'dismissed'
                        ? 'border-l-[#94A3B8]'
                        : report.status === 'action_required'
                          ? 'border-l-[#F43F5E]'
                          : 'border-l-[#F59E0B]',
                  )}
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span
                          className={cn(
                            'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold sm:gap-1.5 sm:px-2.5 sm:text-[11px]',
                            statusPillClasses(report.status),
                          )}
                        >
                          {report.status === 'resolved' ? (
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <span
                              className={cn(
                                'h-1.5 w-1.5 rounded-full',
                                report.status === 'dismissed'
                                  ? 'bg-[#64748B]'
                                  : report.status === 'action_required'
                                    ? 'bg-[#EF4444]'
                                    : 'bg-[#D97706]',
                              )}
                              aria-hidden="true"
                            />
                          )}
                          {REPORT_STATUS_LABELS[report.status]}
                        </span>

                        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#F3F1FE] px-2 py-0.5 text-[10.5px] font-semibold text-[#4338CA] sm:px-2.5 sm:text-[11px]">
                          {reportCategoryLabel(report.target_type)}
                        </span>

                        <span className="text-[11px] font-medium whitespace-nowrap text-[#64748B] sm:text-[11.5px]">
                          Case {formatShortCaseRef(report.id)}
                        </span>
                      </div>

                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() =>
                          setExpandedId((cur) => (cur === report.id ? null : report.id))
                        }
                        className="hidden min-h-[34px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-[#DCD8EB] bg-white px-3 text-xs font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:inline-flex"
                      >
                        {expanded ? 'Hide details' : 'View details'}
                        <ArrowRight
                          className={cn(
                            'h-3.5 w-3.5 transition-transform',
                            expanded && 'rotate-90',
                          )}
                          aria-hidden="true"
                        />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <h2 className="min-w-0 break-words font-sans! text-[16px]! font-semibold! leading-snug! text-[#231E5C]">
                        {report.target_label}
                      </h2>
                      {report.property_name && report.property_name !== report.target_label ? (
                        <p className="text-xs font-medium text-[#5B3FF6]">{report.property_name}</p>
                      ) : null}
                      <p className="text-sm text-[#334155]">
                        {REPORT_REASON_LABELS[report.reason]}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        Sent {formatReportTime(report.created_at)} · Updated{' '}
                        {formatReportTime(report.updated_at)}
                      </p>
                    </div>

                    <div
                      className={cn(
                        'flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed',
                        banner.classes,
                      )}
                    >
                      {isOpen ? (
                        <AlertCircle
                          className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', banner.dot)}
                          aria-hidden="true"
                        />
                      ) : (
                        <CheckCircle2
                          className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', banner.dot)}
                          aria-hidden="true"
                        />
                      )}
                      <span>{banner.text}</span>
                    </div>

                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setExpandedId((cur) => (cur === report.id ? null : report.id))}
                      className="inline-flex min-h-[40px] w-full items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-[#DCD8EB] bg-white px-3 text-xs font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:hidden"
                    >
                      {expanded ? 'Hide details' : 'View details'}
                      <ArrowRight
                        className={cn('h-3.5 w-3.5 transition-transform', expanded && 'rotate-90')}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {expanded ? (
                    <dl className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-[#ECE9F6] bg-[#FAF9FE] p-3.5 text-xs sm:grid-cols-3">
                      <div>
                        <dt className="font-medium text-[#64748B]">Reference</dt>
                        <dd className="mt-0.5 font-semibold text-[#231E5C]">
                          {formatShortCaseRef(report.id)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-[#64748B]">Category</dt>
                        <dd className="mt-0.5 font-semibold text-[#231E5C]">
                          {reportCategoryLabel(report.target_type)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-[#64748B]">Submitted</dt>
                        <dd className="mt-0.5 font-semibold text-[#231E5C]">
                          {formatReportTime(report.created_at)}
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {pages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E3DFEF] bg-white px-4 py-3 text-xs text-[#64748B]">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((value) => value - 1)}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#E3DFEF] bg-white px-3 font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </button>
              <span className="font-medium text-[#475569]">
                Page {page + 1} of {pages}
              </span>
              <button
                type="button"
                disabled={page + 1 >= pages}
                onClick={() => setPage((value) => value + 1)}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#E3DFEF] bg-white px-3 font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </>
      )}

      {/* Trust & Safety Guidelines Card */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#312E81]">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-0.5">
            <h2 className="font-sans! text-sm! font-semibold! text-[#231E5C]">
              DormioStay Trust &amp; Safety Guidelines
            </h2>
            <p className="max-w-none text-xs leading-relaxed text-[#475569]">
              We ensure safe, transparent student housing across Sikkim. You can report listings
              from their pages or visitors from your visits log.
            </p>
          </div>
        </div>
        <Link
          to={LEGAL_DOCUMENTS.guidelines.path}
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#312E81] bg-[#312E81] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[38px]"
        >
          Community Guidelines
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </section>

      {/* File a report destination chooser (reports must target a real listing or visit) */}
      {fileModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="file-report-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/45 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFileModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E3DFEF] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="file-report-heading"
                  className="font-heading text-xl font-semibold text-[#231E5C]"
                >
                  File a report
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                  Choose where you want to submit a report so it links directly to the right visit
                  or listing.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setFileModalOpen(false)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F1FE] hover:text-[#231E5C]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              <Link
                to={isOwner ? '/owner/visits' : '/tenant/visits'}
                onClick={() => setFileModalOpen(false)}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#E3DFEF] bg-[#FAF9FE] p-3.5 transition-colors hover:border-[#C4B5FD] hover:bg-[#F3F1FE]"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#B45309]">
                    <CalendarClock className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-[#231E5C]">
                      Report a {isOwner ? 'visitor' : 'host'}
                    </span>
                    <span className="block text-xs text-[#64748B]">
                      Open your visits log and select “Report this user”.
                    </span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
              </Link>

              <Link
                to="/search"
                onClick={() => setFileModalOpen(false)}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#E3DFEF] bg-[#FAF9FE] p-3.5 transition-colors hover:border-[#C4B5FD] hover:bg-[#F3F1FE]"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EFEAFE] text-[#5B3FF6]">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-[#231E5C]">
                      Report a listing
                    </span>
                    <span className="block text-xs text-[#64748B]">
                      Open the listing page and submit a report from there.
                    </span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
