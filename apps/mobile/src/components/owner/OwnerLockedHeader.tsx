import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../../providers/auth-context';
import { tokens as t } from '../../theme';
import { BrandWordmark } from '../brand-wordmark';
import { HostButton } from './host-application/parts';

/** All a locked Owner gets for navigation: the brand, which leads nowhere, and Sign out. */
export function OwnerLockedHeader() {
  const { logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  // The Owner layout then opens the sign-in screen, which also shows any sign-out problem.
  const signOut = () => {
    setSigningOut(true);
    void logout().finally(() => setSigningOut(false));
  };
  return (
    <View style={styles.row}>
      <BrandWordmark variant="light" size="md" showLogo showPeriod />
      <HostButton label="Sign out" variant="quiet" compact loading={signingOut} onPress={signOut} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing.md,
  },
});
