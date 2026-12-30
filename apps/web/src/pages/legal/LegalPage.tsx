import { useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Check,
  CircleHelp,
  Copy,
  FileText,
  Info,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import {
  LEGAL_DOCUMENTS,
  PENDING_REVIEW_NOTICE,
  SUPPORT_EMAIL,
  type LegalDocumentId,
} from '../../../../legal-content';
import { PageHead } from '../../components/seo/PageHead';
import { useOwnerLock } from '../../lib/owner-lock';
import { cn } from '../../lib/utils';

const DOC_ORDER: LegalDocumentId[] = [
  'terms',
  'privacy',
  'guidelines',
  'verification',
  'faq',
  'contact',
];

const DOC_META: Record<
  LegalDocumentId,
  {
    shortLabel: string;
    icon: typeof FileText;
    topBar: string;
    iconBg: string;
    badgeClass: string;
    bulletDot: string;
    heroWash: string;
  }
> = {
  terms: {
    shortLabel: 'Terms',
    icon: FileText,
    topBar: 'from-[#5B3FF6] via-[#7C3AED] to-[#4F46E5]',
    iconBg: 'from-[#5B3FF6] to-[#7C3AED]',
    badgeClass: 'bg-[#F5F3FF] text-[#4338CA] border-[#DDD6FE]',
    bulletDot: 'bg-[#5B3FF6]',
    heroWash:
      'bg-[radial-gradient(850px_380px_at_12%_0%,rgba(91,63,246,0.10),transparent),radial-gradient(700px_340px_at_90%_20%,rgba(79,70,229,0.08),transparent)]',
  },
  privacy: {
    shortLabel: 'Privacy',
    icon: ShieldCheck,
    topBar: 'from-[#0D9488] via-[#14B8A6] to-[#0284C7]',
    iconBg: 'from-[#0D9488] to-[#0284C7]',
    badgeClass: 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]',
    bulletDot: 'bg-[#0D9488]',
    heroWash:
      'bg-[radial-gradient(850px_380px_at_12%_0%,rgba(13,148,136,0.10),transparent),radial-gradient(700px_340px_at_90%_20%,rgba(2,132,199,0.08),transparent)]',
  },
  guidelines: {
    shortLabel: 'Guidelines',
    icon: BookOpen,
    topBar: 'from-[#4F46E5] via-[#6366F1] to-[#8B5CF6]',
    iconBg: 'from-[#4F46E5] to-[#7C3AED]',
    badgeClass: 'bg-[#EEF2FF] text-[#3730A3] border-[#C7D2FE]',
    bulletDot: 'bg-[#4F46E5]',
    heroWash:
      'bg-[radial-gradient(850px_380px_at_12%_0%,rgba(79,70,229,0.10),transparent),radial-gradient(700px_340px_at_90%_20%,rgba(139,92,246,0.08),transparent)]',
  },
  verification: {
    shortLabel: 'Verification',
    icon: BadgeCheck,
    topBar: 'from-[#10B981] via-[#0D9488] to-[#059669]',
    iconBg: 'from-[#10B981] to-[#059669]',
    badgeClass: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
    bulletDot: 'bg-[#10B981]',
    heroWash:
      'bg-[radial-gradient(850px_380px_at_12%_0%,rgba(16,185,129,0.10),transparent),radial-gradient(700px_340px_at_90%_20%,rgba(13,148,136,0.08),transparent)]',
  },
  faq: {
    shortLabel: 'FAQ',
    icon: CircleHelp,
    topBar: 'from-[#0284C7] via-[#0EA5E9] to-[#6366F1]',
    iconBg: 'from-[#0284C7] to-[#2563EB]',
    badgeClass: 'bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]',
    bulletDot: 'bg-[#0284C7]',
    heroWash:
      'bg-[radial-gradient(850px_380px_at_12%_0%,rgba(2,132,199,0.10),transparent),radial-gradient(700px_340px_at_90%_20%,rgba(99,102,241,0.08),transparent)]',
  },
  contact: {
    shortLabel: 'Contact',
    icon: Mail,
    topBar: 'from-[#EC4899] via-[#F43F5E] to-[#8B5CF6]',
    iconBg: 'from-[#EC4899] to-[#E11D48]',
    badgeClass: 'bg-[#FDF2F8] text-[#BE185D] border-[#FBCFE8]',
    bulletDot: 'bg-[#EC4899]',
    heroWash:
      'bg-[radial-gradient(850px_380px_at_12%_0%,rgba(236,72,153,0.09),transparent),radial-gradient(700px_340px_at_90%_20%,rgba(139,92,246,0.08),transparent)]',
  },
  about: {
    shortLabel: 'About',
    icon: Info,
    topBar: 'from-[#5B3FF6] via-[#7C3AED] to-[#4F46E5]',
    iconBg: 'from-[#5B3FF6] to-[#7C3AED]',
    badgeClass: 'bg-[#F5F3FF] text-[#4338CA] border-[#DDD6FE]',
    bulletDot: 'bg-[#5B3FF6]',
    heroWash:
      'bg-[radial-gradient(850px_380px_at_12%_0%,rgba(91,63,246,0.10),transparent)]',
  },
};

function slugifyHeading(heading: string, index: number): string {
  const slug = heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug ? `section-${slug}` : `section-${index + 1}`;
}

/** One policy or help page. All text comes from the content that Native Mobile will share. */
export function LegalPage({ id }: { id: LegalDocumentId }) {
  const doc = LEGAL_DOCUMENTS[id];
  const meta = DOC_META[id];
  const DocIcon = meta.icon;
  const [copiedEmail, setCopiedEmail] = useState(false);

  // The locked-owner shell has its own narrow frame. Elsewhere the header spans the page.
  const fullWidth = useOwnerLock().state === 'open';
  const orderIndex = DOC_ORDER.indexOf(id);
  const prevDoc = orderIndex > 0 ? LEGAL_DOCUMENTS[DOC_ORDER[orderIndex - 1]!] : null;
  const nextDoc =
    orderIndex >= 0 && orderIndex < DOC_ORDER.length - 1
      ? LEGAL_DOCUMENTS[DOC_ORDER[orderIndex + 1]!]
      : null;

  const handleCopyEmail = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard
      .writeText(SUPPORT_EMAIL)
      .then(() => {
        setCopiedEmail(true);
        window.setTimeout(() => setCopiedEmail(false), 1800);
      })
      .catch(() => undefined);
  };

  return (
    <article
      className={cn(
        'min-h-full w-full bg-[#F5F6FC]',
        fullWidth && 'bg-[#F5F6FC]',
      )}
    >
      <PageHead title={doc.title} description={doc.summary} />

      {/* Color-Coded Hero Header */}
      <div
        className={cn(
          'relative border-b border-[#E3DFEF] bg-white',
          meta.heroWash,
          fullWidth &&
            '-mt-[var(--page-inset)] pt-[calc(var(--page-inset)+1.75rem)] sm:pt-[calc(var(--page-inset)+2.5rem)]',
        )}
      >
        <span
          aria-hidden="true"
          className={cn('absolute inset-x-0 top-0 h-1 bg-gradient-to-r', meta.topBar)}
        />

        <div className="mx-auto max-w-5xl px-4 pb-7 sm:px-6 sm:pb-9">
          {/* Quick Policy Switcher Pills */}
          <nav
            aria-label="Policy and help pages"
            className="mb-6 flex flex-wrap items-center gap-1.5"
          >
            {DOC_ORDER.map((docId) => {
              const item = LEGAL_DOCUMENTS[docId];
              const itemMeta = DOC_META[docId];
              const ItemIcon = itemMeta.icon;
              const active = docId === id;
              return (
                <Link
                  key={docId}
                  to={item.path}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                    active
                      ? 'border-[#1E1B4B] bg-[#1E1B4B] text-white shadow-xs'
                      : 'border-[#E3DFEF] bg-white/85 text-[#475569] hover:border-[#C4B5FD] hover:bg-white hover:text-[#1E1B4B]',
                  )}
                >
                  <ItemIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{itemMeta.shortLabel}</span>
                </Link>
              );
            })}
          </nav>

          {/* Title & Metadata Row */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
            <span
              className={cn(
                'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-md sm:h-14 sm:w-14',
                meta.iconBg,
              )}
            >
              <DocIcon className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
            </span>

            <div className="min-w-0 flex-1 space-y-2.5">
              <h1 className="font-heading text-[1.95rem]! font-semibold! leading-[1.15]! tracking-tight text-[#1E1B4B] sm:text-[2.65rem]! sm:leading-[1.12]!">
                {doc.title}
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-[#475569] sm:text-base">
                {doc.summary}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {doc.version ? (
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-semibold',
                      meta.badgeClass,
                    )}
                  >
                    Version {doc.version}
                  </span>
                ) : null}
                <span className="inline-flex items-center rounded-full border border-[#E3DFEF] bg-white px-3 py-0.5 text-xs font-medium text-[#475569]">
                  {doc.sections.length} {doc.sections.length === 1 ? 'section' : 'sections'}
                </span>
                {doc.pendingReview ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-3 py-0.5 text-xs font-semibold text-[#92400E]">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
                    Draft · Pending review
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Two-Column Content */}
      <div className="mx-auto max-w-5xl px-4 pb-14 pt-7 sm:px-6 sm:pb-16 sm:pt-9">
        <div
          className={cn(
            'grid grid-cols-1 items-start gap-6',
            doc.sections.length > 1 && 'lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-7',
          )}
        >
          {/* Sticky Table of Contents Sidebar */}
          {doc.sections.length > 1 ? (
            <aside
              aria-label="On this page"
              className="hidden space-y-3 lg:sticky lg:top-[calc(var(--nav-offset,76px)+16px)] lg:block"
            >
              <div className="rounded-2xl border border-[#E3DFEF] bg-white p-4 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(35,30,92,0.12)]">
                <p className="mb-2.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#64748B]">
                  On this page
                </p>
                <ol className="space-y-1">
                  {doc.sections.map((section, idx) => {
                    const anchor = slugifyHeading(section.heading, idx);
                    return (
                      <li key={section.heading}>
                        <a
                          href={`#${anchor}`}
                          className="group flex items-start gap-2 rounded-lg px-2 py-1.5 text-xs font-medium leading-snug text-[#475569] transition-colors hover:bg-[#F5F3FF] hover:text-[#1E1B4B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-0.5 shrink-0 font-bold tabular-nums text-[#94A3B8] group-hover:text-[#5B3FF6]"
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span>{section.heading}</span>
                        </a>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {id !== 'contact' ? (
                <div className="rounded-2xl border border-[#DDD6FE] bg-gradient-to-br from-[#F5F3FF] to-white p-4">
                  <p className="text-xs font-bold text-[#1E1B4B]">Questions about this page?</p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-[#64748B]">
                    Reach the DormioStay team anytime.
                  </p>
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B3FF6] hover:underline"
                  >
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    {SUPPORT_EMAIL}
                  </a>
                </div>
              ) : null}
            </aside>
          ) : null}

          {/* Right Document Stream */}
          <div className="min-w-0 space-y-4 sm:space-y-5">
            {doc.pendingReview ? (
              <div
                role="note"
                className="flex items-start gap-3 rounded-2xl border border-[#FDE68A] border-l-4 border-l-[#F59E0B] bg-gradient-to-r from-[#FFFBEB] via-[#FFFDF5] to-white p-4 shadow-xs"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white shadow-xs">
                  <Info className="h-4 w-4" aria-hidden="true" />
                </span>
                <p className="max-w-none! text-sm font-medium leading-relaxed text-[#78350F]">
                  {PENDING_REVIEW_NOTICE}
                </p>
              </div>
            ) : null}

            {id === 'contact' ? (
              <div className="flex flex-col gap-3 rounded-2xl border border-[#FBCFE8] border-l-4 border-l-[#EC4899] bg-gradient-to-r from-[#FDF2F8] via-white to-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#EC4899] to-[#E11D48] text-white shadow-sm">
                    <Mail className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#9D174D]">
                      Support email
                    </p>
                    <p className="mt-0.5 text-sm font-medium text-[#1E1B4B]">
                      Email us at{' '}
                      <a
                        href={`mailto:${SUPPORT_EMAIL}`}
                        className="break-words font-bold text-[#BE185D] underline underline-offset-4 hover:text-[#9D174D]"
                      >
                        {SUPPORT_EMAIL}
                      </a>
                      .
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#FBCFE8] bg-white px-3.5 text-xs font-semibold text-[#9D174D] shadow-xs transition hover:bg-[#FDF2F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EC4899]"
                >
                  {copiedEmail ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy email
                    </>
                  )}
                </button>
              </div>
            ) : null}

            {/* Section Cards */}
            {doc.sections.map((section, idx) => {
              const anchor = slugifyHeading(section.heading, idx);
              return (
                <section
                  key={section.heading}
                  id={anchor}
                  className="scroll-mt-28 rounded-2xl border border-[#E3DFEF] bg-white p-5 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(35,30,92,0.12)] transition-shadow hover:shadow-[0_6px_22px_-14px_rgba(35,30,92,0.18)] sm:p-6"
                >
                  <div className="mb-3 flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-[11px] font-bold tabular-nums',
                        meta.badgeClass,
                      )}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <h2 className="font-heading text-xl font-semibold leading-snug text-[#1E1B4B]">
                      {section.heading}
                    </h2>
                  </div>

                  <div className="space-y-3 sm:pl-10">
                    {section.paragraphs?.map((paragraph) => (
                      <p
                        key={paragraph}
                        className="max-w-none text-[15px] leading-relaxed text-[#334155]"
                      >
                        {paragraph}
                      </p>
                    ))}
                    {section.bullets ? (
                      <ul className="space-y-2.5 text-[15px] leading-relaxed text-[#334155]">
                        {section.bullets.map((bullet) => (
                          <li key={bullet} className="flex items-start gap-2.5 break-words">
                            <span
                              aria-hidden="true"
                              className={cn(
                                'mt-2 h-1.5 w-1.5 shrink-0 rounded-full',
                                meta.bulletDot,
                              )}
                            />
                            <span className="min-w-0 flex-1">{bullet}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </section>
              );
            })}

            {/* Bottom Previous / Next Document Navigation */}
            {prevDoc || nextDoc ? (
              <nav
                aria-label="Adjacent policy pages"
                className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2"
              >
                {prevDoc ? (
                  <Link
                    to={prevDoc.path}
                    className="group flex items-center gap-3 rounded-2xl border border-[#E3DFEF] bg-white p-4 shadow-xs transition hover:border-[#C4B5FD] hover:shadow-sm"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F5F3FF] text-[#5B3FF6] transition-transform group-hover:-translate-x-0.5">
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#64748B]">
                        Previous
                      </span>
                      <span className="block truncate text-sm font-bold text-[#1E1B4B]">
                        {prevDoc.title}
                      </span>
                    </span>
                  </Link>
                ) : (
                  <span className="hidden sm:block" />
                )}

                {nextDoc ? (
                  <Link
                    to={nextDoc.path}
                    className="group flex items-center justify-end gap-3 rounded-2xl border border-[#E3DFEF] bg-white p-4 text-right shadow-xs transition hover:border-[#C4B5FD] hover:shadow-sm"
                  >
                    <span className="min-w-0">
                      <span className="block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#64748B]">
                        Next
                      </span>
                      <span className="block truncate text-sm font-bold text-[#1E1B4B]">
                        {nextDoc.title}
                      </span>
                    </span>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F5F3FF] text-[#5B3FF6] transition-transform group-hover:translate-x-0.5">
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}
