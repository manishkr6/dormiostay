import {
  LEGAL_DOCUMENTS,
  PENDING_REVIEW_NOTICE,
  SUPPORT_EMAIL,
  type LegalDocumentId,
} from '../../../../legal-content';
import { PageHead } from '../../components/seo/PageHead';

/** One policy or help page. All text comes from the content that Native Mobile will share. */
export function LegalPage({ id }: { id: LegalDocumentId }) {
  const doc = LEGAL_DOCUMENTS[id];
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <PageHead title={doc.title} description={doc.summary} />
      <h1 className="font-heading text-3xl font-bold leading-tight text-ink sm:text-4xl">
        {doc.title}
      </h1>
      <p className="mt-3 text-base text-muted">{doc.summary}</p>
      {doc.version && <p className="mt-2 text-sm text-muted">Version {doc.version}</p>}
      {doc.pendingReview && (
        <p
          role="note"
          className="mt-6 rounded-xl border border-border bg-surface-muted p-4 text-sm font-medium text-ink"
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
          <h2 className="font-heading text-xl font-semibold text-ink">{section.heading}</h2>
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
    </article>
  );
}
