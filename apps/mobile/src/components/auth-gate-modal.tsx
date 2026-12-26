import React, { useContext } from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  Image,
  ScrollView,
  StyleSheet,
  Platform,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Bookmark, Calendar, Sparkles, X, ShieldCheck } from 'lucide-react-native';
import { StyledPressable } from './styled-pressable';
import { Button } from './ui';
import { tokens as t } from '../theme';
import { useSession } from '../providers/session-context';
import type { PropertyListing } from '../fixtures/mock-listings';

export interface AuthGateModalProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  featureContext?: 'saved' | 'visits' | 'profile' | 'action';
  property?: PropertyListing | null;
  intendedAction?: string;
  /** Validated internal route to return to after sign-in or sign-up. */
  returnTo?: string;
}

export function AuthGateModal({
  visible,
  onClose,
  title = 'Sign in to continue',
  subtitle = 'Create an account or sign in to unlock personalized features for Sikkim students.',
  featureContext = 'action',
  property,
  intendedAction,
  returnTo,
}: AuthGateModalProps) {
  const router = useRouter();
  const { setIntendedDestination } = useSession();
  const insets = useContext(SafeAreaInsetsContext);

  if (!visible) return null;

  const destination = returnTo ?? (intendedAction?.startsWith('/') ? intendedAction : undefined);

  const handleSignIn = () => {
    if (destination) {
      setIntendedDestination(destination);
    }
    onClose();
    router.push('/auth/login');
  };

  const handleSignUp = () => {
    if (destination) {
      setIntendedDestination(destination);
    }
    onClose();
    router.push('/auth/signup');
  };

  const getContextIcon = () => {
    switch (featureContext) {
      case 'saved':
        return <Bookmark size={28} color={t.colors.violet} />;
      case 'visits':
        return <Calendar size={28} color={t.colors.violet} />;
      default:
        return <Sparkles size={28} color={t.colors.violet} />;
    }
  };

  const displayTitle =
    title !== 'Sign in to continue'
      ? title
      : intendedAction
        ? `Sign in to ${intendedAction}`
        : title;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <View
        style={[
          styles.backdrop,
          { paddingTop: 20 + (insets?.top ?? 0), paddingBottom: 20 + (insets?.bottom ?? 0) },
        ]}
      >
        {/* Behind the dialog, not around it: iOS hides everything inside an accessible element. */}
        <Pressable
          testID="auth-gate-backdrop"
          accessible={false}
          importantForAccessibility="no"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View testID="auth-gate-dialog" style={styles.sheetContainer} accessibilityViewIsModal>
          {/* Close Button */}
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Close sign in dialog"
            hitSlop={10}
            onPress={onClose}
            style={styles.closeBtn}
            pressedStyle={styles.closeBtnPressed}
          >
            <X size={18} color={t.colors.charcoal} />
          </StyledPressable>

          {/* Large text can make this taller than the screen. */}
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.sheetContent}
            bounces={false}
          >
            {/* Icon Header */}
            <View style={styles.iconCircle}>{getContextIcon()}</View>

            {/* Title & Explanatory Subtitle */}
            <Text accessibilityRole="header" style={styles.title}>
              {displayTitle}
            </Text>
            <Text style={styles.subtitle}>{subtitle}</Text>

            {/* In-Context Property Card Preview (if invoked from a listing) */}
            {property && (
              <View style={styles.propertyPreviewCard}>
                <Image
                  source={{ uri: property.coverImage }}
                  style={styles.propertyImage}
                  resizeMode="cover"
                />
                <View style={styles.propertyInfo}>
                  <Text style={styles.propertyName} numberOfLines={1}>
                    {property.name}
                  </Text>
                  <Text style={styles.propertyArea} numberOfLines={1}>
                    📍 {property.area} • {property.distanceToCampus}
                  </Text>
                  <Text style={styles.propertyRent}>
                    ₹{property.monthlyRent.toLocaleString('en-IN')}{' '}
                    <Text style={styles.perMonth}>/ month</Text>
                  </Text>
                </View>
              </View>
            )}

            {/* Student Trust Points */}
            <View style={styles.trustRow}>
              <ShieldCheck size={14} color="#059669" />
              <Text style={styles.trustText}>Every listing is reviewed before it is published</Text>
            </View>

            {/* Action Buttons */}
            <View style={styles.actionButtons}>
              <Button label="Sign in" variant="primary" onPress={handleSignIn} />
              <Button label="Create student account" variant="secondary" onPress={handleSignUp} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue exploring without signing in"
                onPress={onClose}
                style={styles.continueExploringBtn}
              >
                <Text style={styles.continueExploringText}>Continue exploring</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sheetContainer: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#FFFFFF',
    maxHeight: '100%',
    borderRadius: 24,
    position: 'relative',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.25,
        shadowRadius: 24,
      },
      android: {
        elevation: 10,
      },
    }),
  },
  scroll: { flexGrow: 0, borderRadius: 24 },
  sheetContent: { padding: 24 },
  closeBtn: {
    position: 'absolute',
    top: 16,
    right: 16,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  closeBtnPressed: {
    backgroundColor: '#E2E8F0',
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(109, 74, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    alignSelf: 'center',
  },
  title: {
    fontFamily: t.fonts.heading,
    fontSize: 22,
    lineHeight: 28,
    color: t.colors.charcoal,
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: t.colors.slate,
    textAlign: 'center',
    marginBottom: 16,
  },
  propertyPreviewCard: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    marginBottom: 14,
    padding: 8,
    gap: 10,
    alignItems: 'center',
  },
  propertyImage: {
    width: 60,
    height: 60,
    borderRadius: 10,
  },
  propertyInfo: {
    flex: 1,
    gap: 2,
  },
  propertyName: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.charcoal,
  },
  propertyArea: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
  },
  propertyRent: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.violet,
  },
  perMonth: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.slate,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 20,
  },
  trustText: {
    fontFamily: t.fonts.medium,
    fontSize: 11,
    color: '#059669',
  },
  actionButtons: {
    gap: 10,
  },
  continueExploringBtn: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  continueExploringText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.slate,
  },
});
