import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '../lib/api-client';
import {
  formatProfileError,
  profileAccessDenied,
  getMyProfileApi,
  updateMyProfileApi,
  type OwnProfileResponse,
  type UpdateProfilePayload,
} from '../lib/profile-api';
import { useAuth } from '../providers/auth-context';
import { AccountSummaryCard, ProfileFormCard } from './profile-editor';
import { Card, ErrorState, Heading, LoadingState } from './ui';

export function OwnProfileSection({ expectedRole }: { expectedRole: 'tenant' | 'owner' }) {
  const { status, user, sessionGeneration } = useAuth();
  if ((status !== 'authenticated' && status !== 'loading') || user?.role !== expectedRole) {
    return null;
  }
  return (
    <AccountProfile
      key={JSON.stringify([user.id, sessionGeneration])}
      expectedRole={expectedRole}
      userId={user.id}
    />
  );
}

function AccountProfile({
  expectedRole,
  userId,
}: {
  expectedRole: 'tenant' | 'owner';
  userId: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { status, logout, refreshSession, credentialForUser, syncProfile } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const queryKey = ['own-profile', userId] as const;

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

  const profileQuery = useQuery({
    queryKey,
    enabled: status === 'authenticated',
    networkMode: 'always',
    queryFn: ({ signal }) => getMyProfileApi(credentialForUser(userId), signal).then(ownResponse),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        return false;
      }
      return failureCount < 1;
    },
  });

  useEffect(() => {
    if (profileAccessDenied(profileQuery.error)) {
      void refreshSession();
    }
  }, [profileQuery.error, queryClient, refreshSession]);

  const currentQuery = () => queryClient.getQueryCache().find({ queryKey, exact: true });
  function validatedCredential() {
    try {
      return credentialForUser(userId);
    } catch {
      return undefined;
    }
  }

  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: async (payload: UpdateProfilePayload) => {
      const scope = lifetime.current;
      const originalQuery = currentQuery();
      if (!scope || scope.signal.aborted || !originalQuery) return undefined;
      const token = validatedCredential();
      if (!token) return undefined;
      function isCurrent() {
        if (scope?.signal.aborted || currentQuery() !== originalQuery) return false;
        return validatedCredential() === token;
      }
      try {
        const updated = ownResponse(await updateMyProfileApi(payload, token, scope.signal));
        if (!isCurrent()) return undefined;
        void queryClient.cancelQueries({ queryKey, exact: true });
        queryClient.setQueryData(queryKey, updated);
        syncProfile(userId, updated.profile);
        return updated.profile;
      } catch (error) {
        if (!isCurrent()) return undefined;
        if (profileAccessDenied(error)) {
          queryClient.removeQueries({ queryKey, exact: true });
          void refreshSession();
        }
        throw error;
      }
    },
  });

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  if (profileQuery.isLoading) {
    return (
      <Card>
        <Heading>Loading your profile…</Heading>
        <LoadingState />
      </Card>
    );
  }

  const readError = profileQuery.error;
  const errorCard = readError && (
    <Card>
      <ErrorState
        message={formatProfileError(readError)}
        onRetry={() => void profileQuery.refetch()}
      />
    </Card>
  );
  const transientFailure =
    readError instanceof ApiError &&
    (readError.code === 'NETWORK_ERROR' ||
      readError.code === 'TIMEOUT' ||
      (readError.status ?? 0) >= 500);
  if (!profileQuery.data || (readError && !transientFailure)) return errorCard;

  return (
    <View style={{ gap: 16 }}>
      {errorCard}
      <AccountSummaryCard
        account={profileQuery.data.account}
        onResetPassword={() => router.push('/auth/forgot-password')}
        onOpenHelp={() => router.push('/help')}
        onSignOut={() => void handleSignOut()}
        signingOut={signingOut}
      />
      <ProfileFormCard
        data={profileQuery.data}
        isSaving={mutation.isPending}
        onSave={async (payload) => {
          const originalQuery = currentQuery();
          const result = await mutation.mutateAsync(payload);
          if (
            !validatedCredential() ||
            lifetime.current?.signal.aborted ||
            !originalQuery ||
            currentQuery() !== originalQuery
          )
            return undefined;
          return result;
        }}
      />
    </View>
  );
}
