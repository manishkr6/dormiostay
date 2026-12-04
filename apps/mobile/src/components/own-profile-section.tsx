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
  const { status, user } = useAuth();
  if (status !== 'authenticated' || user?.role !== expectedRole) return null;
  return <AccountProfile key={user.id} expectedRole={expectedRole} userId={user.id} />;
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
  const { logout, refreshSession, credentialForUser, syncProfile } = useAuth();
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
  const mutation = useMutation({
    onMutate: currentQuery,
    networkMode: 'always',
    mutationFn: (payload: UpdateProfilePayload) => {
      const scope = lifetime.current;
      if (!scope || scope.signal.aborted) throw new Error('Profile closed');
      return updateMyProfileApi(payload, credentialForUser(userId), scope.signal).then(ownResponse);
    },
    onSuccess: (updated, _payload, originalQuery) => {
      if (lifetime.current?.signal.aborted || !originalQuery || currentQuery() !== originalQuery)
        return;
      void queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData(queryKey, updated);
      syncProfile(userId, updated.profile);
    },
    onError: (error, _payload, originalQuery) => {
      if (lifetime.current?.signal.aborted || !originalQuery || currentQuery() !== originalQuery)
        return;
      if (profileAccessDenied(error)) {
        queryClient.removeQueries({ queryKey, exact: true });
        void refreshSession();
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

  if (profileQuery.isError) {
    return (
      <Card>
        <ErrorState
          message={formatProfileError(profileQuery.error)}
          onRetry={() => void profileQuery.refetch()}
        />
      </Card>
    );
  }

  if (!profileQuery.data) {
    return null;
  }

  return (
    <View style={{ gap: 16 }}>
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
          await mutation.mutateAsync(payload);
        }}
      />
    </View>
  );
}
