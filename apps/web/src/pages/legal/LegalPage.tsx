import {
  LEGAL_DOCUMENTS,
  PENDING_REVIEW_NOTICE,
  SUPPORT_EMAIL,
  type LegalDocumentId,
} from '../../../../legal-content';
import { PageHead } from '../../components/seo/PageHead';
import { useOwnerLock } from '../../lib/owner-lock';
import { cn } from '../../lib/utils';

/** One policy or help page. All text comes from the content that Native Mobile will share. */
export function LegalPage({ id }: { id: LegalDocumentId }) {
  const doc = LEGAL_DOCUMENTS[id];
  // The locked-owner shell has its own narrow frame. Elsewhere the header spans the page.
  const fullWidth = useOwnerLock().state === 'open';
  return (
    <article className={cn('w-full', fullWidth && 'bg-white')}>
      <PageHead title={doc.title} description={doc.summary} />
      <div
        className={cn(
          'border-b border-[#E7E5F0]',
          fullWidth &&
            '-mt-[var(--page-inset)] bg-[#F8F7FB] pt-[calc(var(--page-inset)+2rem)] sm:pt-[calc(var(--page-inset)+2.75rem)]',
        )}
      >
        <div className="mx-auto max-w-3xl px-4 pb-7 sm:px-6 sm:pb-9">
          <h1 className="font-heading text-[1.875rem]! font-semibold! leading-[1.15]! tracking-tight text-[#1E1B4B] sm:text-[2.75rem]! sm:leading-[1.15]!">
            {doc.title}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#475569]">{doc.summary}</p>
          {doc.version && <p className="mt-2 text-sm text-[#5B6478]">Version {doc.version}</p>}
        </div>
      </div>
      <div className="mx-auto max-w-3xl px-4 pb-12 pt-7 sm:px-6 sm:pb-16 sm:pt-9">
        {doc.pendingReview && (
          <p
            role="note"
            className="max-w-none! rounded-xl border border-[#E0D9FB] bg-[#F6F3FF] p-4 text-sm font-medium text-ink"
          >
            {PENDING_REVIEW_NOTICE}
          </p>
        )}
        {id === 'contact' && (
          <p className="mt-8 text-base text-ink">
            Email us at{' '}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="break-words font-semibold text-primary-600 underline underline-offset-4"
            >
              {SUPPORT_EMAIL}
            </a>
            .
          </p>
        )}
        {doc.sections.map((section) => (
          <section key={section.heading} className="mt-8">
            <h2 className="font-heading text-xl font-semibold text-[#1E1B4B]">{section.heading}</h2>
            {section.paragraphs?.map((paragraph) => (
              <p key={paragraph} className="mt-3 text-base leading-relaxed text-ink">
                {paragraph}
              </p>
            ))}
            {section.bullets && (
              <ul className="mt-3 list-disc space-y-2 pl-6 text-base leading-relaxed text-ink">
                {section.bullets.map((bullet) => (
                  <li key={bullet} className="break-words">
                    {bullet}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </article>
  );
}
