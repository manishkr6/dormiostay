import { Link } from 'react-router';
import { LEGAL_DOCUMENTS, type LegalDocumentId } from '../../../../legal-content';

const ORDER: readonly LegalDocumentId[] = [
  'terms',
  'privacy',
  'guidelines',
  'verification',
  'faq',
  'contact',
  'about',
];

/** Links to every policy and help page, for footers that have no other navigation. */
export function LegalLinks({
  className,
  linkClassName,
}: {
  className?: string;
  linkClassName?: string;
}) {
  return (
    <nav aria-label="Policies and help" className={className}>
      {ORDER.map((id) => (
        <Link key={id} to={LEGAL_DOCUMENTS[id].path} className={linkClassName}>
          {LEGAL_DOCUMENTS[id].title}
        </Link>
      ))}
    </nav>
  );
}
