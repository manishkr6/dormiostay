import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';

export function PropertyDetailPlaceholderPage() {
  const { slug } = useParams();
  const navigate = useNavigate();

  return (
    <>
      <PageHead
        title="Property details coming soon"
        description="Full property detail pages are scheduled for T-27."
        noIndex
      />
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <EmptyState
          title="Full property details arrive in T-27"
          description={
            slug
              ? `You selected "${slug}". Individual property gallery, room breakdown, and visit request views will be available in the next discovery milestone.`
              : 'Individual property detail pages will be available in the next discovery milestone.'
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button type="button" variant="secondary" onClick={() => navigate(-1)}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Go back
              </Button>
              <Link
                to="/search"
                className="inline-flex items-center justify-center rounded-full bg-primary-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-700"
              >
                Browse all stays
              </Link>
            </div>
          }
        />
      </div>
    </>
  );
}
