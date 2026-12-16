import { useQuery } from '@tanstack/react-query';
import { Building2, Plus, ArrowRight, Eye, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { ApiError } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import { getMyProfileApi } from '../../lib/profile-api';
import { propertyPreviewPath } from '../../lib/property-detail-api';
import {
  isPropertyEditable,
  listOwnerProperties,
  ownerPropertiesQueryKey,
  type PropertyStatus,
} from '../../lib/properties-api';

function statusTone(status: PropertyStatus): 'neutral' | 'info' | 'warning' | 'success' | 'error' {
  switch (status) {
    case 'approved':
      return 'success';
    case 'pending_review':
      return 'info';
    case 'changes_requested':
      return 'warning';
    case 'rejected':
    case 'suspended':
      return 'error';
    default:
      return 'neutral';
  }
}

export function OwnerPropertiesPage() {
  const { user, status } = useAuth();
  if (status !== 'authenticated' || user?.role !== 'owner') return null;
  return <OwnerPropertiesContent key={user.id} ownerId={user.id} userStatus={user.status} />;
}

function OwnerPropertiesContent({ ownerId, userStatus }: { ownerId: string; userStatus: string }) {
  const profileQuery = useQuery({
    queryKey: ['owner', ownerId, 'profile'],
    queryFn: ({ signal }) => getMyProfileApi(signal),
    retry: false,
  });
  const applicationStatus = profileQuery.data?.account.owner_application_status ?? null;
  const isApprovedOwner =
    userStatus === 'active' && profileQuery.isSuccess && applicationStatus === 'approved';

  const propertiesQuery = useQuery({
    enabled: !profileQuery.isLoading && isApprovedOwner,
    queryKey: ownerPropertiesQueryKey(ownerId),
    queryFn: ({ signal }) => listOwnerProperties(signal),
    retry: false,
  });

  const apiErr = propertiesQuery.error instanceof ApiError ? propertiesQuery.error : null;
  const notApproved =
    !isApprovedOwner || apiErr?.code === 'OWNER_NOT_APPROVED' || userStatus !== 'active';

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <PageHead
        title="My Properties | DormioStay Owner"
        description="Create, resume, and manage your DormioStay property drafts."
      />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6D4AFF]">
            Owner Studio
          </p>
          <h1 className="font-heading text-2xl font-bold text-[#312E81] sm:text-3xl">
            Your properties
          </h1>
          <p className="text-sm text-[#64748B]">
            Start a new listing or resume an existing property draft anytime.
          </p>
        </div>

        {isApprovedOwner && !notApproved ? (
          <Link
            to="/owner/properties/new"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#6D4AFF] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#5538D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2 motion-reduce:transition-none"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add new property
          </Link>
        ) : null}
      </div>

      {profileQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton label="Checking owner eligibility" className="h-24 w-full rounded-2xl" />
          <Skeleton label="Loading properties" className="h-24 w-full rounded-2xl" />
        </div>
      ) : profileQuery.isError ? (
        <ErrorState
          title="Could not check host approval"
          onRetry={() => void profileQuery.refetch()}
        />
      ) : notApproved ? (
        <Card className="space-y-3 border border-[#E5E2DA] bg-[#FEF3C7]/60 p-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#92400E]" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="font-heading text-lg font-semibold text-[#312E81]">
                {userStatus !== 'active'
                  ? 'Account restricted'
                  : 'Host verification required before listing'}
              </h2>
              <p className="text-sm text-[#64748B]">
                {userStatus !== 'active'
                  ? 'Your owner account is currently suspended or inactive and cannot create or edit properties.'
                  : 'Only approved hosts can create and manage property listings. Complete or check your host application first.'}
              </p>
            </div>
          </div>
          <div>
            <Link
              to="/owner/application"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#312E81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#43309F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
            >
              Go to host application
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      ) : propertiesQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton label="Loading property drafts" className="h-28 w-full rounded-2xl" />
          <Skeleton label="Loading property drafts" className="h-28 w-full rounded-2xl" />
        </div>
      ) : propertiesQuery.error ? (
        <ErrorState
          title="Could not load your properties"
          description={
            propertiesQuery.error instanceof Error
              ? propertiesQuery.error.message
              : 'Please try again in a moment.'
          }
          onRetry={() => void propertiesQuery.refetch()}
        />
      ) : (propertiesQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No property drafts yet"
          description="Use our seven-step guided wizard to introduce your property, pin its location, add room pricing, and upload photos."
          action={
            <Link
              to="/owner/properties/new"
              className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#6D4AFF] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#5538D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create your first property
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {(propertiesQuery.data ?? []).map((prop) => {
            const activeRooms = prop.rooms.filter((r) => r.is_active).length;
            const activeImages = prop.images.filter((i) => i.is_active).length;
            const editable = isPropertyEditable(prop.status);
            return (
              <Card
                key={prop.id}
                className="flex flex-col justify-between gap-4 border border-[#E5E2DA] bg-white p-5 sm:flex-row sm:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EDE9FE] text-[#312E81]">
                      <Building2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h2 className="font-heading text-lg font-semibold text-[#312E81]">
                      {prop.name}
                    </h2>
                    <Badge tone={statusTone(prop.status)}>{prop.status.replace(/_/g, ' ')}</Badge>
                    {prop.verification_status === 'verified' ? (
                      <Badge tone="success">Verified</Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-[#64748B]">
                    {prop.location ? prop.location.public_address_text : 'Location not set'} ·{' '}
                    {activeRooms} {activeRooms === 1 ? 'room type' : 'room types'} · {activeImages}{' '}
                    {activeImages === 1 ? 'photo' : 'photos'}
                  </p>
                  {prop.status === 'changes_requested' && prop.review_notes ? (
                    <p className="text-xs text-amber-800">
                      <strong>Requested changes:</strong> {prop.review_notes}
                    </p>
                  ) : prop.status === 'rejected' && prop.rejection_reason ? (
                    <p className="text-xs text-red-700">
                      <strong>Rejection reason:</strong> {prop.rejection_reason}
                    </p>
                  ) : prop.status === 'suspended' && prop.suspension_reason ? (
                    <p className="text-xs text-red-700">
                      <strong>Suspension reason:</strong> {prop.suspension_reason}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={propertyPreviewPath(prop.slug)}
                    aria-label={`Preview ${prop.name} as students will see it`}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-[#312E81] transition-colors hover:bg-[#F3F0FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] motion-reduce:transition-none"
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    Preview
                  </Link>
                  <Link
                    to={`/owner/properties/${prop.id}/edit`}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#CFCABD] bg-white px-4 py-2 text-sm font-semibold text-[#312E81] transition-colors hover:border-[#6D4AFF] hover:bg-[#F3F0FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] motion-reduce:transition-none"
                  >
                    {editable ? 'Resume draft' : 'View summary'}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
