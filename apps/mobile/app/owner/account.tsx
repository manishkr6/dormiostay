import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Constants from 'expo-constants';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BadgeCheck,
  Bell,
  ChevronRight,
  Compass,
  FileCheck2,
  FileText,
  Flag,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  LogOut,
  Mail,
  Pencil,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react-native';
import { SUPPORT_EMAIL } from '../../../legal-content';
import { legalRoute } from '../../src/components/legal-document';
import { OwnProfileSection } from '../../src/components/own-profile-section';
import { OWNER_APPLICATION_LABELS } from '../../src/components/profile-editor';
import { ConnectionBadges } from '../../src/components/screen';
import { StyledPressable } from '../../src/components/styled-pressable';
import {
  InfoRow,
  MenuRow,
  RowDivider,
  RowGroup,
  StatusPill,
  tenantCard,
  type PillTone,
} from '../../src/components/tenant-ui';
import { isDevelopment } from '../../src/lib/config';
import type { OwnerApplicationStatus, OwnProfileResponse } from '../../src/lib/profile-api';
import { useOptionalAuth } from '../../src/providers/auth-context';
import { useOptionalNotifications } from '../../src/providers/notifications-context';
import { tokens as t } from '../../src/theme';

const CANVAS_BG = '#f5f4fa';
const HERO_RADIUS = 28;
const SLATE_ICON_BG = '#f1f5f9';
const EMERALD_ICON_BG = '#d1fae5';
const AMBER_ICON_BG = '#fef3c7';
const RED_ICON_BG = '#fee2e2';

const APP_SHORT_CAPTION: Record<OwnerApplicationStatus, string> = {
  not_available: 'Start now',
  draft: 'Draft saved',
  submitted: 'In review',
  needs_info: 'Action needed',
  approved: 'Approved',
  rejected: 'Rejected',
};

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'O';
  const picked = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return picked.map((word) => Array.from(word)[0]!.toUpperCase()).join('');
}

function fallbackDisplayName(email?: string | null): string {
  if (!email) return 'Owner';
  const local = email
    .split('@')[0]
    ?.replace(/[._-]+/g, ' ')
    .trim();
  if (!local) return 'Owner';
  return local.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function accountStatusTone(status?: string): PillTone {
  if (status === 'active') return 'emerald';
  if (status === 'suspended') return 'amber';
  return 'rose';
}

export default function OwnerAccountScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const formYRef = useRef<number | null>(null);
  const focusNameRef = useRef<(() => void) | null>(null);

  const auth = useOptionalAuth();
  const notifications = useOptionalNotifications();

  const [loadedProfile, setLoadedProfile] = useState<OwnProfileResponse | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const stackBento = fontScale >= 1.6;
  const unreadCount = notifications?.unreadCount ?? null;
  const showUnread = unreadCount !== null && unreadCount > 0;
  const alertsCaption =
    unreadCount === null ? 'View inbox' : unreadCount > 0 ? `${unreadCount} unread` : 'Up to date';

  const appVersion = Constants.expoConfig?.version?.trim();
  const footerText = appVersion ? `DormioStay · Version ${appVersion}` : 'DormioStay';

  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light', true);
      return () => {
        setStatusBarStyle('dark', true);
      };
    }, []),
  );

  const handleEditPress = () => {
    const y = formYRef.current;
    if (y !== null) scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true });
    setTimeout(() => focusNameRef.current?.(), 180);
  };

  const handleSignOut = async () => {
    if (!auth?.logout || signingOut) return;
    setSigningOut(true);
    try {
      await auth.logout();
    } finally {
      setSigningOut(false);
    }
  };

  const account = loadedProfile?.account ?? auth?.user ?? null;
  const fullName =
    loadedProfile?.profile.full_name?.trim() ||
    auth?.profile?.full_name?.trim() ||
    fallbackDisplayName(account?.email);
  const email = account?.email ?? '';
  const emailVerified = Boolean(account?.email_verified);
  const accountStatus = account?.status ?? 'active';
  const appStatus: OwnerApplicationStatus =
    loadedProfile?.account.owner_application_status ?? 'not_available';
  const appLabel = loadedProfile
    ? OWNER_APPLICATION_LABELS[appStatus]
    : 'Checking verification status…';
  const appCaption = loadedProfile ? APP_SHORT_CAPTION[appStatus] : 'Verification';

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 28 }]}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        {/* Solid Deep Navy curved hero — zero purple glow across Owner screens */}
        <View style={[styles.hero, { paddingTop: insets.top + 8 }]}>
          <View style={styles.navBar}>
            <View style={styles.navSide} />
            <Text accessibilityRole="header" style={styles.navTitle}>
              Account
            </Text>
            <View style={[styles.navSide, styles.navSideEnd]}>
              {loadedProfile ? (
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit contact details"
                  onPress={handleEditPress}
                  hitSlop={{ top: 7, bottom: 7, left: 4, right: 4 }}
                  style={styles.editPill}
                  pressedStyle={styles.navBtnPressed}
                >
                  <Pencil size={13} color={t.colors.surface} accessible={false} />
                  <Text style={styles.editPillText}>Edit</Text>
                </StyledPressable>
              ) : null}
            </View>
          </View>

          <View key={fontScale} style={styles.heroUserRow}>
            <View
              style={styles.heroAvatarWrap}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <View style={styles.heroAvatar}>
                <Text style={styles.heroAvatarText} allowFontScaling={false}>
                  {initials(fullName)}
                </Text>
              </View>
              {emailVerified ? (
                <View style={styles.heroCheckBadge}>
                  <BadgeCheck size={14} color={t.colors.surface} accessible={false} />
                </View>
              ) : null}
            </View>

            <View style={styles.heroTextCol}>
              <Text accessibilityRole="header" style={styles.heroName}>
                {fullName}
              </Text>
              {email ? (
                <Text
                  style={styles.heroEmail}
                  selectable
                  accessibilityLabel={`Email address: ${email}, read-only`}
                >
                  {email}
                </Text>
              ) : null}
              <View style={styles.heroBadges}>
                <View accessible accessibilityLabel="Owner" style={styles.heroRolePill}>
                  <Text style={styles.heroRolePillText}>Owner</Text>
                </View>
                {emailVerified ? (
                  <View
                    accessible
                    accessibilityLabel="Email verified"
                    style={styles.heroVerifiedPill}
                  >
                    <BadgeCheck size={13} color={t.colors.successText} accessible={false} />
                    <Text style={styles.heroVerifiedText}>Verified</Text>
                  </View>
                ) : (
                  <View
                    accessible
                    accessibilityLabel="Email unverified"
                    style={styles.heroUnverifiedPill}
                  >
                    <View style={styles.heroUnverifiedDot} />
                    <Text style={styles.heroUnverifiedText}>Unverified</Text>
                  </View>
                )}
              </View>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          <ConnectionBadges />

          {/* Overlapping 3-column bento quick-action row */}
          <View style={stackBento ? styles.bentoStack : styles.bentoRow}>
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel="Host Verification Application"
              onPress={() => router.push('/owner/application' as Href)}
              style={[styles.bentoCard, stackBento && styles.bentoCardStacked]}
              pressedStyle={styles.bentoCardPressed}
            >
              <View
                style={[
                  styles.bentoIconWell,
                  {
                    backgroundColor:
                      appStatus === 'approved'
                        ? EMERALD_ICON_BG
                        : appStatus === 'needs_info' || appStatus === 'rejected'
                          ? AMBER_ICON_BG
                          : t.colors.lavender,
                  },
                ]}
              >
                <FileCheck2
                  size={18}
                  color={
                    appStatus === 'approved'
                      ? t.colors.successText
                      : appStatus === 'needs_info' || appStatus === 'rejected'
                        ? t.colors.warningText
                        : t.colors.violet
                  }
                  accessible={false}
                />
              </View>
              <View style={stackBento ? styles.bentoTextStacked : styles.bentoText}>
                <Text style={styles.bentoTitle}>Application</Text>
                <Text style={styles.bentoCaption}>{appCaption}</Text>
              </View>
            </StyledPressable>

            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel={
                showUnread ? `Notifications, ${unreadCount} unread` : 'Notifications'
              }
              onPress={() => router.push('/owner/notifications' as Href)}
              style={[styles.bentoCard, stackBento && styles.bentoCardStacked]}
              pressedStyle={styles.bentoCardPressed}
            >
              <View style={[styles.bentoIconWell, { backgroundColor: t.colors.lavender }]}>
                <Bell size={18} color={t.colors.violet} accessible={false} />
                {showUnread ? (
                  <View style={styles.alertBadge}>
                    <Text style={styles.alertBadgeText} allowFontScaling={false}>
                      {unreadCount > 99 ? '99+' : String(unreadCount)}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={stackBento ? styles.bentoTextStacked : styles.bentoText}>
                <Text style={styles.bentoTitle}>
                  {showUnread ? `Notifications (${unreadCount})` : 'Notifications'}
                </Text>
                <Text style={[styles.bentoCaption, showUnread && styles.bentoCaptionUnread]}>
                  {alertsCaption}
                </Text>
              </View>
            </StyledPressable>

            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel="My reports"
              onPress={() => router.push('/owner/reports' as Href)}
              style={[styles.bentoCard, stackBento && styles.bentoCardStacked]}
              pressedStyle={styles.bentoCardPressed}
            >
              <View style={[styles.bentoIconWell, { backgroundColor: AMBER_ICON_BG }]}>
                <Flag size={18} color={t.colors.warningText} accessible={false} />
              </View>
              <View style={stackBento ? styles.bentoTextStacked : styles.bentoText}>
                <Text style={styles.bentoTitle}>Reports</Text>
                <Text style={styles.bentoCaption}>Safety log</Text>
              </View>
            </StyledPressable>
          </View>

          {/* Compact Account Summary card (preserves all server-managed read-only status info) */}
          <View style={styles.sectionBlock}>
            <View style={styles.summaryHeaderRow}>
              <Text accessibilityRole="header" style={styles.sectionLabel}>
                Account Summary
              </Text>
              <StatusPill
                label={`Status: ${accountStatus}`}
                tone={accountStatusTone(accountStatus)}
              />
            </View>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryExplain}>
                Account identity, role, and verification state are server-managed and read-only.
              </Text>
              <RowDivider />
              <MenuRow
                icon={
                  <FileCheck2
                    size={18}
                    color={appStatus === 'approved' ? t.colors.successText : t.colors.violet}
                    accessible={false}
                  />
                }
                iconBg={appStatus === 'approved' ? EMERALD_ICON_BG : t.colors.lavender}
                label="Owner verification status"
                description={appLabel}
                onPress={() => router.push('/owner/application' as Href)}
              />
              <RowDivider />
              <InfoRow
                icon={<Mail size={18} color={t.colors.violet} accessible={false} />}
                iconBg={t.colors.pastelPurple}
                label="Support contact"
                value={SUPPORT_EMAIL}
              />
            </View>
          </View>

          {/* Inline Owner Contact Details Editor (loading / error / form) */}
          <View
            style={styles.profileState}
            onLayout={(event) => {
              formYRef.current = event.nativeEvent.layout.y;
            }}
          >
            <OwnProfileSection
              expectedRole="owner"
              variant="owner"
              hideAccountSummary
              onProfileLoaded={setLoadedProfile}
              onFocusNameReady={(fn) => {
                focusNameRef.current = fn;
              }}
            />
          </View>

          {/* Explore & Discovery */}
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>DISCOVER STAYS</Text>
            <RowGroup>
              <MenuRow
                icon={<Compass size={18} color={t.colors.violet} accessible={false} />}
                iconBg={t.colors.lavender}
                label="Explore stays"
                description="Browse public listings across Sikkim"
                onPress={() => router.push('/')}
              />
              <RowDivider />
              <MenuRow
                icon={<Search size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Search stays"
                description="Filter by area, price, and sharing"
                onPress={() => router.push('/search' as Href)}
              />
            </RowGroup>
          </View>

          {/* Account & Security */}
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>ACCOUNT & SECURITY</Text>
            <RowGroup>
              <MenuRow
                icon={<KeyRound size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Change or Reset Password"
                description="Send a reset link to your email"
                onPress={() => router.push('/auth/forgot-password')}
              />
              <RowDivider />
              <MenuRow
                icon={<LifeBuoy size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Help & Safety Guides"
                description="Support resources and hosting tips"
                onPress={() => router.push('/help')}
              />
            </RowGroup>
          </View>

          {/* Policies and help (header label preserved for showcase tests) */}
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>Policies and help</Text>
            <RowGroup>
              <MenuRow
                icon={<FileText size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Terms of Use"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('terms'))}
              />
              <RowDivider />
              <MenuRow
                icon={<FileText size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Privacy Policy"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('privacy'))}
              />
              <RowDivider />
              <MenuRow
                icon={<ShieldCheck size={18} color={t.colors.success} accessible={false} />}
                iconBg={t.colors.verifiedBg}
                label="Community and Listing Guidelines"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('guidelines'))}
              />
              <RowDivider />
              <MenuRow
                icon={<BadgeCheck size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="How Verification Works"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('verification'))}
              />
              <RowDivider />
              <MenuRow
                icon={<HelpCircle size={18} color={t.colors.violet} accessible={false} />}
                iconBg={t.colors.pastelPurple}
                label="Frequently Asked Questions"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('faq'))}
              />
              <RowDivider />
              <MenuRow
                icon={<Mail size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Contact"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('contact'))}
              />
              <RowDivider />
              <MenuRow
                icon={<Sparkles size={18} color={t.colors.violet} accessible={false} />}
                iconBg={t.colors.pastelPurple}
                label="About DormioStay"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('about'))}
              />
            </RowGroup>
          </View>

          {/* Standalone red Sign Out card */}
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel={signingOut ? 'Signing out…' : 'Sign Out'}
            accessibilityState={{ disabled: signingOut, busy: signingOut }}
            disabled={signingOut}
            onPress={() => void handleSignOut()}
            style={[styles.signOutCard, signingOut && styles.dimmed]}
            pressedStyle={styles.signOutCardPressed}
          >
            <View style={styles.signOutIconWell}>
              <LogOut size={18} color={t.colors.errorText} accessible={false} />
            </View>
            <Text style={styles.signOutText}>{signingOut ? 'Signing out…' : 'Sign Out'}</Text>
            <ChevronRight size={18} color={t.colors.slate} accessible={false} />
          </StyledPressable>

          {/* Developer Tools */}
          {__DEV__ && isDevelopment() ? (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionLabel}>DEVELOPER TOOLS</Text>
              <RowGroup>
                <MenuRow
                  icon={<Sparkles size={18} color={t.colors.violet} accessible={false} />}
                  label="Component Showcase"
                  description="Design system validation (Development Only)"
                  onPress={() => router.push('/showcase')}
                />
              </RowGroup>
            </View>
          ) : null}

          <Text style={styles.footerVersion}>{footerText}</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: CANVAS_BG },
  scroll: { flex: 1, backgroundColor: CANVAS_BG },
  scrollContent: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  hero: {
    backgroundColor: t.colors.navy,
    paddingHorizontal: 14,
    paddingBottom: 46,
    borderBottomLeftRadius: HERO_RADIUS,
    borderBottomRightRadius: HERO_RADIUS,
    gap: 18,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: t.target,
  },
  navSide: { flex: 1, minHeight: t.target, alignItems: 'flex-start', justifyContent: 'center' },
  navSideEnd: { alignItems: 'flex-end' },
  navBtnPressed: { opacity: 0.72 },
  navTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 18,
    lineHeight: 24,
    color: t.colors.surface,
    textAlign: 'center',
  },
  editPill: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.26)',
  },
  editPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 17,
    color: t.colors.surface,
  },
  heroUserRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 2,
  },
  heroAvatarWrap: { position: 'relative', width: 64, height: 64 },
  heroAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: t.colors.lavender,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAvatarText: {
    fontFamily: t.fonts.bold,
    fontSize: 22,
    color: t.colors.navy,
  },
  heroCheckBadge: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: t.colors.verifiedGreen,
    borderWidth: 2,
    borderColor: t.colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTextCol: { flex: 1, minWidth: 0, gap: 4 },
  heroName: {
    fontFamily: t.fonts.bold,
    fontSize: 22,
    lineHeight: 28,
    color: t.colors.surface,
    letterSpacing: -0.2,
  },
  heroEmail: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    lineHeight: 18,
    color: 'rgba(224, 215, 255, 0.9)',
  },
  heroBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  heroRolePill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  heroRolePillText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.surface,
  },
  heroVerifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.verifiedBg,
  },
  heroVerifiedText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.successText,
  },
  heroUnverifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.warningBg,
  },
  heroUnverifiedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: t.colors.amber,
  },
  heroUnverifiedText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.warningText,
  },
  body: {
    paddingHorizontal: 12,
    gap: 16,
  },
  bentoRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: -28,
  },
  bentoStack: {
    gap: 8,
    marginTop: -24,
  },
  bentoCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    paddingVertical: 13,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 7,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  bentoCardStacked: {
    flexDirection: 'row',
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  bentoCardPressed: { opacity: 0.86, backgroundColor: t.colors.pastelPurple },
  bentoIconWell: {
    position: 'relative',
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBadge: {
    position: 'absolute',
    top: -5,
    right: -6,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: t.colors.error,
    borderWidth: 1.5,
    borderColor: t.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBadgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 10,
    lineHeight: 12,
    color: t.colors.surface,
  },
  bentoText: { alignItems: 'center', gap: 1, width: '100%' },
  bentoTextStacked: { flex: 1, alignItems: 'flex-start', gap: 1 },
  bentoTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 17,
    color: t.colors.navy,
    textAlign: 'center',
  },
  bentoCaption: {
    fontFamily: t.fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.slate,
    textAlign: 'center',
  },
  bentoCaptionUnread: {
    color: t.colors.violetPressed,
    fontFamily: t.fonts.bold,
  },
  sectionBlock: { gap: 8 },
  summaryHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 2,
  },
  sectionLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.7,
    color: t.colors.slate,
    paddingHorizontal: 2,
  },
  summaryCard: {
    ...tenantCard,
    borderRadius: 18,
    overflow: 'hidden',
  },
  summaryExplain: {
    width: '100%',
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: t.colors.slate,
    paddingHorizontal: t.spacing.lg,
    paddingVertical: 12,
  },
  profileState: { gap: 0 },
  signOutCard: {
    ...tenantCard,
    borderRadius: 18,
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing.md,
    paddingHorizontal: t.spacing.lg,
    paddingVertical: 13,
  },
  signOutCardPressed: { backgroundColor: t.colors.errorBg },
  signOutIconWell: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: RED_ICON_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutText: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.errorText,
  },
  dimmed: { opacity: 0.5 },
  footerVersion: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.slate,
    textAlign: 'center',
    paddingTop: 4,
  },
});
