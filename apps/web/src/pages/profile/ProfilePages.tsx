import { useLayoutEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { isTransientError } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import {
  formatProfileError,
  profileAccessDenied,
  getMyProfileApi,
  updateMyProfileApi,
  type OwnProfileResponse,
  type UpdateProfilePayload,
} from '../../lib/profile-api';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { AccountSummarySection, ProfileEditForm } from '../../components/profile/ProfileSections';
import { OwnerAccountView } from '../../components/profile/OwnerAccountView';

interface WorkspaceProps {
  expectedRole: 'tenant' | 'owner';
  heading: string;
  subtitle: string;
}
function SharedProfileWorkspace(props: WorkspaceProps) {
  const { status, user } = useAuth();
  if (status !== 'authenticated' || user?.role !== props.expectedRole) return null;
  return <AccountProfile key={user.id} {...props} userId={user.id} />;
}
function AccountProfile({
  expectedRole,
  heading,
  subtitle,
  userId,
}: WorkspaceProps & { userId: string }) {
  const { logout, refreshSession } = useAuth();
  const queryClient = useQueryClient();
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const profileQueryKey = ['own-profile', userId] as const;

  const lifetime = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  function ownResponse(data: OwnProfileResponse) {
    if (
      data.account.id !== userId ||
      data.account.role !== expectedRole ||
      data.account.status !== 'active'
    ) {
      throw new Error('Profile identity changed');
    }
    return data;
  }

  const profileQuery = useQuery<OwnProfileResponse>({
    queryKey: profileQueryKey,
    networkMode: 'always',
    queryFn: ({ signal }) => getMyProfileApi(signal).then(ownResponse),
    retry: false,
  });

  const currentQuery = () =>
    queryClient.getQueryCache().find({ queryKey: profileQueryKey, exact: true });
  const updateMutation = useMutation({
    onMutate: currentQuery,
    networkMode: 'always',
    mutationFn: (payload: UpdateProfilePayload) => {
      const scope = lifetime.current;
      if (!scope || scope.signal.aborted) throw new Error('Profile closed');
      return updateMyProfileApi(payload, scope.signal).then(ownResponse);
    },
    onSuccess: (updated, _payload, originalQuery) => {
      if (lifetime.current?.signal.aborted || !originalQuery || currentQuery() !== originalQuery)
        return;
      void queryClient.cancelQueries({ queryKey: profileQueryKey, exact: true });
      setSaveError(null);
      setSaveSuccess('Profile updated successfully.');
      queryClient.setQueryData(profileQueryKey, updated);
      void refreshSession();
    },
    onError: (err, _payload, originalQuery) => {
      if (lifetime.current?.signal.aborted || !originalQuery || currentQuery() !== originalQuery)
        return;
      setSaveSuccess(null);
      setSaveError(formatProfileError(err));
      if (profileAccessDenied(err)) {
        queryClient.removeQueries({ queryKey: profileQueryKey, exact: true });
        void refreshSession();
      }
    },
  });

  if (profileQuery.isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={
          expectedRole === 'owner'
            ? 'px-3.5 py-10 text-sm text-muted sm:px-6 lg:px-0'
            : 'py-10 text-sm text-muted'
        }
      >
        Loading your {expectedRole === 'owner' ? 'owner account' : 'student profile'}…
      </div>
    );
  }

  // A failed refresh keeps the form that is being filled in.
  if (profileQuery.isError && !(profileQuery.data && isTransientError(profileQuery.error))) {
    const isExpired = profileAccessDenied(profileQuery.error);
    return (
      <div className={expectedRole === 'owner' ? 'px-3.5 py-6 sm:px-6 lg:px-0' : undefined}>
        <Card className="p-6 space-y-4" role="alert">
          <div className="flex items-center gap-2 text-error-text font-medium text-sm">
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{formatProfileError(profileQuery.error)}</span>
          </div>
          <div className="flex flex-wrap gap-3">
            {isExpired ? (
              <Button type="button" variant="primary" onClick={() => void refreshSession()}>
                Refresh session
              </Button>
            ) : (
              <Button type="button" variant="secondary" onClick={() => void profileQuery.refetch()}>
                Retry
              </Button>
            )}
          </div>
        </Card>
      </div>
    );
  }

  const data = profileQuery.data;
  if (!data) {
    return null;
  }

  const handleSubmitPayload = async (payload: UpdateProfilePayload) => {
    setSaveError(null);
    setSaveSuccess(null);
    // A failure is reported by the mutation's onError.
    return updateMutation.mutateAsync(payload).then(
      (updated) => updated.profile,
      () => null,
    );
  };

  if (expectedRole === 'owner') {
    return (
      <OwnerAccountView
        account={data.account}
        profile={data.profile}
        isSaving={updateMutation.isPending}
        saveError={saveError}
        saveSuccess={saveSuccess}
        onLogout={logout}
        onSubmitPayload={handleSubmitPayload}
      />
    );
  }

  return (
    <section aria-labelledby="profile-heading" className="space-y-6 py-6 max-w-3xl">
      <div>
        <h1 id="profile-heading" className="font-heading text-3xl text-ink">
          {heading}
        </h1>
        <p className="mt-1 text-sm text-muted">{subtitle}</p>
      </div>

      <AccountSummarySection account={data.account} onLogout={logout} />

      <ProfileEditForm
        role={data.account.role}
        profile={data.profile}
        isSaving={updateMutation.isPending}
        saveError={saveError}
        saveSuccess={saveSuccess}
        onSubmitPayload={handleSubmitPayload}
      />
    </section>
  );
}

export function TenantProfilePage() {
  return (
    <SharedProfileWorkspace
      expectedRole="tenant"
      heading="Student Profile"
      subtitle="Manage your personal contact details and stay preferences."
    />
  );
}

export function OwnerAccountPage() {
  return (
    <SharedProfileWorkspace
      expectedRole="owner"
      heading="Owner Account"
      subtitle="Manage your property owner contact details and view account status."
    />
  );
}
