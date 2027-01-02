import { useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { LogOut } from 'lucide-react-native';
import { useAuth } from '../../providers/auth-context';
import { tokens as t } from '../../theme';
import { BrandWordmark } from '../brand-wordmark';
import { StyledPressable } from '../styled-pressable';
import { HostButton } from './host-application/parts';
import { host } from './host-application/theme';

/** Top bar with DormioStay brand wordmark and Sign out button. */
export function OwnerLockedHeader({
  variant = 'light',
  leftAction,
}: {
  variant?: 'light' | 'dark';
  leftAction?: ReactNode;
}) {
  const { logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  // The Owner layout then opens the sign-in screen, which also shows any sign-out problem.
  const signOut = () => {
    setSigningOut(true);
    void logout().finally(() => setSigningOut(false));
  };

  if (variant === 'dark') {
    return (
      <View style={styles.row}>
        <View style={styles.leftCluster}>
          {leftAction}
          <BrandWordmark variant="dark" size="md" showLogo showPeriod />
        </View>
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          accessibilityState={{ disabled: signingOut, busy: signingOut }}
          disabled={signingOut}
          onPress={signOut}
          style={[styles.darkSignOut, signingOut && styles.dimmed]}
          pressedStyle={styles.darkSignOutPressed}
        >
          {signingOut ? (
            <ActivityIndicator size="small" color={t.colors.surface} />
          ) : (
            <LogOut size={14} color={t.colors.surface} accessible={false} />
          )}
          <Text style={styles.darkSignOutText}>Sign out</Text>
        </StyledPressable>
      </View>
    );
  }

  return (
    <View style={styles.row}>
      <BrandWordmark variant="light" size="md" showLogo showPeriod />
      <HostButton
        label="Sign out"
        variant="quiet"
        compact
        icon={<LogOut size={15} color={host.heading} accessible={false} />}
        loading={signingOut}
        onPress={signOut}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing.sm,
  },
  leftCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  darkSignOut: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  darkSignOutPressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  darkSignOutText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 16,
    color: t.colors.surface,
  },
  dimmed: { opacity: 0.6 },
});
