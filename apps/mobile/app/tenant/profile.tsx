import { useState, type ReactNode } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { type Href, useRouter } from 'expo-router';
import {
  ArrowLeft,
  User,
  ShieldCheck,
  HelpCircle,
  LifeBuoy,
  ChevronRight,
  Sparkles,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen } from '../../src/components/screen';
import { Body, Button, Card, Heading } from '../../src/components/ui';
import { LegalDocumentLinks, legalRoute } from '../../src/components/legal-document';
import { OwnProfileSection } from '../../src/components/own-profile-section';
import { useSession } from '../../src/providers/session-context';
import { useOptionalAuth } from '../../src/providers/auth-context';
import { isDevelopment } from '../../src/lib/config';
import { tokens as t } from '../../src/theme';

function MenuItem({
  icon,
  label,
  description,
  accessibilityLabel,
  onPress,
}: {
  icon: ReactNode;
  label: string;
  description: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.menuItem, pressed ? styles.menuItemPressed : null]}
    >
      <View style={styles.menuIconWrapper}>{icon}</View>
      <View style={styles.menuContent}>
        <Text style={styles.menuLabel}>{label}</Text>
        <Text style={styles.menuDesc}>{description}</Text>
      </View>
      <ChevronRight size={18} color={t.colors.slate} />
    </Pressable>
  );
}

/** Opened from the avatar on Home; it is not a tab. */
export default function TenantProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [backPressed, setBackPressed] = useState(false);
  const { isGuest, setIntendedDestination } = useSession();
  const auth = useOptionalAuth();
  const showGuest = isGuest && !(auth?.status === 'loading' && auth.user?.role === 'tenant');

  const handleSignIn = () => {
    setIntendedDestination('/tenant/profile');
    router.push('/auth/login');
  };

  const handleSignUp = () => {
    setIntendedDestination('/tenant/profile');
    router.push('/auth/signup');
  };

  return (
    <View style={[styles.screenWrapper, { paddingTop: insets.top }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to Home"
        onPress={() => router.navigate(showGuest ? '/' : '/tenant')}
        onPressIn={() => setBackPressed(true)}
        onPressOut={() => setBackPressed(false)}
        style={[styles.back, backPressed ? { opacity: 0.6 } : null]}
      >
        <ArrowLeft size={20} color={t.colors.navy} accessible={false} />
        <Text style={styles.backText}>Home</Text>
      </Pressable>
      <Screen
        bleedTop
        title="Student Profile"
        subtitle="Manage your personal information and student preferences"
      >
        {showGuest ? (
          /* Premium Guest Profile Presentation */
          <View style={styles.guestProfileCard}>
            <View style={styles.avatarCircle}>
              <User size={32} color={t.colors.violet} />
            </View>
            <View style={styles.guestBadge}>
              <Text style={styles.guestBadgeText}>Guest Session</Text>
            </View>
            <Text style={styles.guestTitle}>Welcome to DormioStay</Text>
            <Text style={styles.guestSubtitle}>
              Sign in to manage your saved stays, request visits, and keep your details up to date.
            </Text>

            <View style={styles.authButtonsRow}>
              <Button label="Sign in" variant="primary" onPress={handleSignIn} />
              <Button label="Create student account" variant="secondary" onPress={handleSignUp} />
            </View>
          </View>
        ) : (
          <>
            <OwnProfileSection expectedRole="tenant" />
            <Button
              label="My reports"
              variant="secondary"
              onPress={() => router.push('/tenant/reports' as Href)}
            />
          </>
        )}

        {/* Public Information, Help & Resources */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>HELP & SIKKIM STUDENT GUIDES</Text>
        </View>

        <View style={styles.menuCard}>
          <MenuItem
            icon={<Sparkles size={18} color={t.colors.violet} />}
            label="How DormioStay Works"
            description="What DormioStay does for students and owners"
            accessibilityLabel="How DormioStay works guide"
            onPress={() => router.push(legalRoute('about'))}
          />
          <View style={styles.menuDivider} />
          <MenuItem
            icon={<LifeBuoy size={18} color={t.colors.violet} />}
            label="Help & Support"
            description="Common questions and how to contact DormioStay"
            accessibilityLabel="Help and support"
            onPress={() => router.push('/help')}
          />
          <View style={styles.menuDivider} />
          <MenuItem
            icon={<ShieldCheck size={18} color="#059669" />}
            label="Safety & Student Support"
            description="How to report a problem and what to do in an emergency"
            accessibilityLabel="Safety and student support"
            onPress={() => router.push(legalRoute('guidelines'))}
          />
          <View style={styles.menuDivider} />
          <MenuItem
            icon={<HelpCircle size={18} color={t.colors.violet} />}
            label="Frequently Asked Questions"
            description="Searching, visits, rent payments and the Verified badge"
            accessibilityLabel="Frequently asked questions"
            onPress={() => router.push(legalRoute('faq'))}
          />
        </View>

        <Card>
          <Heading>Policies and help</Heading>
          <LegalDocumentLinks exclude="faq" onOpen={(id) => router.push(legalRoute(id))} />
        </Card>

        {/* Development Tools */}
        {__DEV__ && isDevelopment() && (
          <Card>
            <Heading>Developer Tools</Heading>
            <Body muted>
              Design system validation and component catalog verification (Development Only).
            </Body>
            <View style={{ gap: 10, marginTop: 10 }}>
              <Button
                label="Component Showcase"
                variant="secondary"
                onPress={() => router.push('/showcase')}
              />
              <Button label="Exit to Explore" variant="ghost" onPress={() => router.replace('/')} />
            </View>
          </Card>
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: t.colors.ivory,
  },
  back: {
    alignSelf: 'flex-start',
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
  },
  backText: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.navy },
  guestProfileCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
    marginBottom: 8,
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(109, 74, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  guestBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    marginBottom: 10,
  },
  guestBadgeText: {
    fontSize: 11,
    fontFamily: t.fonts.medium,
    color: t.colors.slate,
  },
  guestTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 22,
    lineHeight: 28,
    color: t.colors.charcoal,
    textAlign: 'center',
    marginBottom: 6,
  },
  guestSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: t.colors.slate,
    textAlign: 'center',
    marginBottom: 20,
  },
  authButtonsRow: {
    width: '100%',
    gap: 10,
  },
  sectionHeader: {
    paddingTop: 8,
    paddingBottom: 4,
  },
  sectionTitle: {
    fontSize: 11,
    fontFamily: t.fonts.bold,
    color: t.colors.slate,
    letterSpacing: 0.8,
  },
  menuCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 12,
  },
  menuItemPressed: {
    backgroundColor: '#F8FAFC',
  },
  menuIconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuContent: {
    flex: 1,
    gap: 2,
  },
  menuLabel: {
    fontSize: 14,
    fontFamily: t.fonts.bold,
    color: t.colors.charcoal,
  },
  menuDesc: {
    fontSize: 11,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
  },
  menuDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginLeft: 62,
  },
});
