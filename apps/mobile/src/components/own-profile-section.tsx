import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { AlertCircle } from 'lucide-react-native';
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
import { tokens as t } from '../theme';
import {
  AccountSummaryCard,
  ProfileFormCard,
  type ProfileVariant,
  type TenantEditorControls,
} from './profile-editor';
import { tenantCard } from './tenant-ui';
import { Button, Card, ErrorState, Heading, LoadingState } from './ui';

export function OwnProfileSection({
  expectedRole,
  variant = 'default',
  hideAccountSummary = false,
  editor,
  onProfileLoaded,
  onFocusNameReady,
}: {
  expectedRole: 'tenant' | 'owner';
  /** Opt-in Tenant or Owner mobile look. */
  variant?: ProfileVariant;
  /** Used by Tenant Profile and Owner Account where the hero and menu are rendered by the screen. */
  hideAccountSummary?: boolean;
  /** Opens and closes the Tenant editor. Until then only the load states show here. */
  editor?: TenantEditorControls;
  /** Receives the profile while it can be shown and edited, for the hero and menu. */
  onProfileLoaded?: (data: OwnProfileResponse | null) => void;
  /** Receives a callback to focus the Full name input (Owner Account Edit button). */
  onFocusNameReady?: (focus: () => void) => void;
}) {
  const { status, user, sessionGeneration } = useAuth();
  if ((status !== 'authenticated' && status !== 'loading') || user?.role !== expectedRole) {
    return null;
  }
  return (
    <AccountProfile
      key={JSON.stringify([user.id, sessionGeneration])}
      expectedRole={expectedRole}
      userId={user.id}
      variant={variant}
      hideAccountSummary={hideAccountSummary}
      editor={editor}
      onProfileLoaded={onProfileLoaded}
      onFocusNameReady={onFocusNameReady}
    />
  );
}

function AccountProfile({
  expectedRole,
  userId,
  variant,
  hideAccountSummary,
  editor,
  onProfileLoaded,
  onFocusNameReady,
}: {
  expectedRole: 'tenant' | 'owner';
  userId: string;
  variant: ProfileVariant;
  hideAccountSummary: boolean;
  editor: TenantEditorControls | undefined;
  onProfileLoaded: ((data: OwnProfileResponse | null) => void) | undefined;
  onFocusNameReady: ((focus: () => void) => void) | undefined;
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

  const readError = profileQuery.error;
  const transientFailure =
    readError instanceof ApiError &&
    (readError.code === 'NETWORK_ERROR' ||
      readError.code === 'TIMEOUT' ||
      (readError.status ?? 0) >= 500);
  const profile = readError && !transientFailure ? undefined : profileQuery.data;
  useEffect(() => {
    onProfileLoaded?.(profile ?? null);
  }, [onProfileLoaded, profile]);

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

  const modern = variant === 'tenant' || variant === 'owner';

  if (profileQuery.isLoading) {
    if (modern) {
      return (
        <View style={styles.tenantStateCard} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={t.colors.violet} />
          <View style={styles.tenantStateText}>
            <Text style={styles.tenantStateTitle}>Loading your profile…</Text>
            <Text style={styles.tenantStateBody}>
              {variant === 'owner'
                ? 'Fetching your host contact details.'
                : 'Fetching your contact details and preferences.'}
            </Text>
          </View>
        </View>
      );
    }
    return (
      <Card>
        <Heading>Loading your profile…</Heading>
        <LoadingState />
      </Card>
    );
  }

  const errorCard =
    readError &&
    (modern ? (
      <View
        style={styles.tenantErrorCard}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
      >
        <View style={styles.tenantErrorIcon}>
          <AlertCircle size={18} color={t.colors.errorText} accessible={false} />
        </View>
        <View style={styles.tenantStateText}>
          <Text style={styles.tenantErrorTitle}>Could not load profile</Text>
          <Text style={styles.tenantErrorBody}>{formatProfileError(readError)}</Text>
        </View>
        <Button label="Retry" variant="secondary" onPress={() => void profileQuery.refetch()} />
      </View>
    ) : (
      <Card>
        <ErrorState
          message={formatProfileError(readError)}
          onRetry={() => void profileQuery.refetch()}
        />
      </Card>
    ));
  if (!profile) return errorCard;

  return (
    <View style={{ gap: 16 }}>
      {errorCard}
      {hideAccountSummary ? null : (
        <AccountSummaryCard
          account={profile.account}
          fullName={profile.profile.full_name}
          profile={profile.profile}
          variant={variant}
          onResetPassword={() => router.push('/auth/forgot-password')}
          onOpenHelp={() => router.push('/help')}
          onSignOut={() => void handleSignOut()}
          signingOut={signingOut}
        />
      )}
      <ProfileFormCard
        data={profile}
        variant={variant}
        editor={editor}
        isSaving={mutation.isPending}
        onFocusNameReady={onFocusNameReady}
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

const styles = StyleSheet.create({
  // Their own top margin: the Tenant screen gives this section no gap while neither shows.
  tenantStateCard: {
    ...tenantCard,
    marginTop: 16,
    borderRadius: 18,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  tenantStateText: { flex: 1, gap: 2 },
  tenantStateTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  tenantStateBody: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  tenantErrorCard: {
    marginTop: 16,
    backgroundColor: t.colors.errorBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#fecaca',
    padding: 16,
    gap: 12,
  },
  tenantErrorIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: '#fee2e2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tenantErrorTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.errorText,
  },
  tenantErrorBody: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: t.colors.charcoal,
  },
});
