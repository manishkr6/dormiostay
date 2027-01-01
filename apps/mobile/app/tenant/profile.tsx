import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import {
  BadgeCheck,
  Bell,
  Calendar,
  ChevronLeft,
  CheckCircle2,
  ChevronRight,
  Compass,
  FileText,
  Flag,
  Heart,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  LogOut,
  Mail,
  Pencil,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  User,
  UserRound,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SUPPORT_EMAIL } from '../../../legal-content';
import { legalRoute } from '../../src/components/legal-document';
import { OwnProfileSection } from '../../src/components/own-profile-section';
import { housingSummary } from '../../src/components/profile-editor';
import type { ProfileEditorTarget } from '../../src/components/profile-editor-modal';
import { ConnectionBadges } from '../../src/components/screen';
import { StyledPressable } from '../../src/components/styled-pressable';
import {
  InfoRow,
  MenuRow,
  RowDivider,
  RowGroup,
  StatusPill,
  tenantCard,
} from '../../src/components/tenant-ui';
import { Button } from '../../src/components/ui';
import { isDevelopment } from '../../src/lib/config';
import type { OwnProfileResponse } from '../../src/lib/profile-api';
import { useOptionalAuth } from '../../src/providers/auth-context';
import { useOptionalNotifications } from '../../src/providers/notifications-context';
import { useSession } from '../../src/providers/session-context';
import { tokens as t } from '../../src/theme';

const CANVAS_BG = '#f5f4fa';
const HERO_RADIUS = 28;
/** Faint circles around one centre, so the violet glow fades out instead of ending in an edge. */
const HERO_GLOW = [380, 320, 260, 200, 140].map((size) => ({
  width: size,
  height: size,
  borderRadius: size / 2,
  top: 60 - size / 2,
  right: 60 - size / 2,
}));
const SLATE_ICON_BG = '#f1f5f9';
const ROSE_ICON_BG = '#fce7f3';
const AMBER_ICON_BG = '#fef3c7';
const RED_ICON_BG = '#fee2e2';
const SAVED_NOTICE_MS = 6000;

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'S';
  const picked = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return picked.map((word) => Array.from(word)[0]!.toUpperCase()).join('');
}

function fallbackDisplayName(email?: string | null): string {
  if (!email) return 'Student';
  const local = email
    .split('@')[0]
    ?.replace(/[._-]+/g, ' ')
    .trim();
  if (!local) return 'Student';
  return local.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** Opened from the avatar on Home; it is not a tab. */
export default function TenantProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const profileStateYRef = useRef<number | null>(null);

  const { isGuest, setIntendedDestination } = useSession();
  const auth = useOptionalAuth();
  const notifications = useOptionalNotifications();

  const [loadedProfile, setLoadedProfile] = useState<OwnProfileResponse | null>(null);
  // Both belong to the session they were made in, so neither outlives a change of account.
  const sessionKey = `${auth?.user?.id ?? ''}:${auth?.sessionGeneration ?? ''}`;
  const [editorRequest, setEditorRequest] = useState<{
    sessionKey: string;
    target: ProfileEditorTarget;
  } | null>(null);
  const [savedIn, setSavedIn] = useState<string | null>(null);
  const editorTarget = editorRequest?.sessionKey === sessionKey ? editorRequest.target : null;
  const showSaved = savedIn === sessionKey;
  const [signingOut, setSigningOut] = useState(false);

  const showGuest = isGuest && !(auth?.status === 'loading' && auth.user?.role === 'tenant');
  const stackBento = fontScale >= 1.6;
  const unreadCount = notifications?.unreadCount ?? null;
  const hasUnread = !showGuest && unreadCount !== null && unreadCount > 0;
  const alertsCaption =
    unreadCount === null ? 'View inbox' : unreadCount > 0 ? `${unreadCount} unread` : 'Up to date';

  const appVersion = Constants.expoConfig?.version?.trim();
  const footerText = appVersion ? `DormioStay · Version ${appVersion}` : 'DormioStay';

  // Light status bar icons over the curved navy hero while this screen is focused. On Android the
  // editor's white header is behind them instead; the iOS sheet leaves the status bar alone.
  const editorUnderStatusBar = Platform.OS === 'android' && editorTarget !== null;
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle(editorUnderStatusBar ? 'dark' : 'light', true);
      return () => {
        setStatusBarStyle('dark', true);
      };
    }, [editorUnderStatusBar]),
  );

  useEffect(() => {
    if (savedIn === null) return;
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility('Profile updated');
    const timer = setTimeout(() => setSavedIn(null), SAVED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [savedIn]);

  const canGoBack = typeof router.canGoBack === 'function' ? router.canGoBack() : true;
  const handleBack = () => router.navigate(showGuest ? '/' : '/tenant');

  const handleSignIn = () => {
    setIntendedDestination('/tenant/profile');
    router.push('/auth/login');
  };

  const handleSignUp = () => {
    setIntendedDestination('/tenant/profile');
    router.push('/auth/signup');
  };

  const openEditor = (target: ProfileEditorTarget) => {
    if (!loadedProfile) {
      // Nothing to edit yet: show the loading or error card, which has the Retry button.
      const y = profileStateYRef.current;
      if (y !== null) scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
      return;
    }
    setSavedIn(null);
    // Android copies the icon colour into the editor's window as it opens, so set it first.
    if (Platform.OS === 'android') setStatusBarStyle('dark', true);
    setEditorRequest({ sessionKey, target });
  };
  const closeEditor = () => setEditorRequest(null);
  const handleSaved = () => {
    closeEditor();
    setSavedIn(sessionKey);
    // The updated name and the confirmation are at the top.
    scrollRef.current?.scrollTo({ y: 0, animated: true });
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
  const housing = loadedProfile ? housingSummary(loadedProfile.profile) : null;
  const roleLabel = account?.role === 'owner' ? 'Owner' : 'Student';

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 24 }]}
        bounces={false}
      >
        {/* Edge-to-edge curved navy hero extending seamlessly behind the status bar */}
        <View style={[styles.hero, { paddingTop: insets.top + 8 }]}>
          {HERO_GLOW.map((glow) => (
            <View key={glow.width} style={[styles.heroGlow, glow]} pointerEvents="none" />
          ))}
          <View style={styles.heroGlowBottom} pointerEvents="none" />

          <View style={styles.navBar}>
            <View style={styles.navSide}>
              {canGoBack ? (
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to Home"
                  onPress={handleBack}
                  style={styles.navBackTarget}
                  pressedStyle={styles.navBtnPressed}
                >
                  <View testID="profile-back-circle" style={styles.navBackCircle}>
                    <ChevronLeft size={22} color={t.colors.surface} accessible={false} />
                  </View>
                </StyledPressable>
              ) : null}
            </View>

            <Text accessibilityRole="header" style={styles.navTitle}>
              Profile
            </Text>

            <View style={[styles.navSide, styles.navSideEnd]}>
              {!showGuest ? (
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit profile"
                  onPress={() => openEditor('top')}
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

          {showGuest ? (
            <View key={fontScale} style={styles.guestHeroBody}>
              <View
                style={styles.heroAvatar}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <User size={28} color={t.colors.navy} accessible={false} />
              </View>
              <View style={styles.heroTextCol}>
                <Text accessibilityRole="header" style={styles.heroName}>
                  Welcome to DormioStay
                </Text>
                <Text style={styles.heroSubtitle}>
                  Manage your personal information and student preferences
                </Text>
                <View style={styles.heroBadges}>
                  <StatusPill label="Guest Session" tone="violet" />
                </View>
              </View>
            </View>
          ) : (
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
                  <View accessible accessibilityLabel={roleLabel} style={styles.heroRolePill}>
                    <Text style={styles.heroRolePillText}>{roleLabel}</Text>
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
          )}
        </View>

        <View style={styles.body}>
          <ConnectionBadges />

          {showGuest ? (
            <View style={styles.guestCard}>
              <Text style={styles.guestCardTitle}>Sign in to unlock your profile</Text>
              <Text style={styles.guestCardBody}>
                Save stays, request visits, track alerts, and keep your preferences synced across
                devices.
              </Text>
              <View style={styles.guestActions}>
                <Button label="Sign in" variant="primary" onPress={handleSignIn} />
                <Button label="Create student account" variant="secondary" onPress={handleSignUp} />
              </View>
            </View>
          ) : (
            /* Overlapping 3-column Bento Quick-Action Row */
            <View style={stackBento ? styles.bentoStack : styles.bentoRow}>
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Saved stays"
                onPress={() => router.push('/tenant/saved' as Href)}
                style={[styles.bentoCard, stackBento && styles.bentoCardStacked]}
                pressedStyle={styles.bentoCardPressed}
              >
                <View style={[styles.bentoIconWell, { backgroundColor: ROSE_ICON_BG }]}>
                  <Heart size={18} color="#be123c" accessible={false} />
                </View>
                <View style={stackBento ? styles.bentoTextStacked : styles.bentoText}>
                  <Text style={styles.bentoTitle}>Saved</Text>
                  <Text style={styles.bentoCaption}>Shortlist</Text>
                </View>
              </StyledPressable>

              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="My visits"
                onPress={() => router.push('/tenant/visits' as Href)}
                style={[styles.bentoCard, stackBento && styles.bentoCardStacked]}
                pressedStyle={styles.bentoCardPressed}
              >
                <View style={[styles.bentoIconWell, { backgroundColor: t.colors.lavender }]}>
                  <Calendar size={18} color={t.colors.violet} accessible={false} />
                </View>
                <View style={stackBento ? styles.bentoTextStacked : styles.bentoText}>
                  <Text style={styles.bentoTitle}>Visits</Text>
                  <Text style={styles.bentoCaption}>Schedule</Text>
                </View>
              </StyledPressable>

              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel={
                  hasUnread ? `Alerts, ${unreadCount} unread` : `Alerts, ${alertsCaption}`
                }
                onPress={() => router.push('/tenant/notifications' as Href)}
                style={[styles.bentoCard, stackBento && styles.bentoCardStacked]}
                pressedStyle={styles.bentoCardPressed}
              >
                <View style={[styles.bentoIconWell, { backgroundColor: t.colors.lavender }]}>
                  <Bell size={18} color={t.colors.violet} accessible={false} />
                  {hasUnread ? (
                    <View style={styles.alertBadge}>
                      <Text style={styles.alertBadgeText} allowFontScaling={false}>
                        {unreadCount > 99 ? '99+' : String(unreadCount)}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View style={stackBento ? styles.bentoTextStacked : styles.bentoText}>
                  <Text style={styles.bentoTitle}>Alerts</Text>
                  <Text style={[styles.bentoCaption, hasUnread && styles.bentoCaptionUnread]}>
                    {alertsCaption}
                  </Text>
                </View>
              </StyledPressable>
            </View>
          )}

          {showSaved && !showGuest ? (
            <View style={styles.savedBanner} accessibilityLiveRegion="polite">
              <CheckCircle2 size={18} color={t.colors.successText} accessible={false} />
              <Text style={styles.savedBannerText}>Profile updated</Text>
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss profile updated message"
                onPress={() => setSavedIn(null)}
                style={styles.savedBannerClose}
                pressedStyle={styles.dimmed}
              >
                <X size={16} color={t.colors.successText} accessible={false} />
              </StyledPressable>
            </View>
          ) : null}

          {/* Explore Action Banner */}
          <View
            style={[
              styles.exploreBanner,
              stackBento && styles.exploreBannerWrap,
              showGuest && styles.sectionOffsetReset,
            ]}
          >
            <View style={styles.exploreIconWell}>
              <Compass size={20} color={t.colors.surface} accessible={false} />
            </View>
            <View style={[styles.exploreTextCol, stackBento && styles.exploreTextColWrap]}>
              <Text style={styles.exploreTitle}>Looking for a stay?</Text>
              <Text style={styles.exploreSubtitle}>Browse PGs across Sikkim</Text>
            </View>
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel="Explore stays"
              onPress={() => router.push((showGuest ? '/search' : '/tenant/explore') as Href)}
              hitSlop={{ top: 5, bottom: 5 }}
              style={styles.exploreCta}
              pressedStyle={styles.exploreCtaPressed}
            >
              <Text style={styles.exploreCtaText}>Explore</Text>
            </StyledPressable>
          </View>

          {/* ACCOUNT & SAFETY */}
          {!showGuest ? (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionLabel}>ACCOUNT & SAFETY</Text>
              <RowGroup>
                <MenuRow
                  icon={<UserRound size={18} color={t.colors.navy} accessible={false} />}
                  iconBg={SLATE_ICON_BG}
                  label="Personal info"
                  description="Name, phone & preferences"
                  onPress={() => openEditor('top')}
                />
                <RowDivider />
                <MenuRow
                  icon={<SlidersHorizontal size={18} color={t.colors.violet} accessible={false} />}
                  iconBg={t.colors.lavender}
                  label="Housing preferences"
                  description={
                    loadedProfile
                      ? (housing ?? 'Set budget & preferred areas')
                      : 'Budget & preferred areas'
                  }
                  accessibilityValue={housing ?? undefined}
                  onPress={() => openEditor('housing')}
                />
                <RowDivider />
                <MenuRow
                  icon={<Flag size={18} color={t.colors.warningText} accessible={false} />}
                  iconBg={AMBER_ICON_BG}
                  label="My reports"
                  description="Listing or user reports"
                  onPress={() => router.push('/tenant/reports' as Href)}
                />
                <RowDivider />
                <MenuRow
                  icon={<KeyRound size={18} color={t.colors.navy} accessible={false} />}
                  iconBg={SLATE_ICON_BG}
                  label="Change or Reset Password"
                  description="Send a reset link to your email"
                  onPress={() => router.push('/auth/forgot-password')}
                />
              </RowGroup>
            </View>
          ) : null}

          {/* Loading and error states of the profile, and the full-screen editor (signed-in only) */}
          {!showGuest ? (
            <View
              style={styles.profileState}
              onLayout={(event) => {
                profileStateYRef.current = event.nativeEvent.layout.y;
              }}
            >
              <OwnProfileSection
                expectedRole="tenant"
                variant="tenant"
                hideAccountSummary
                editor={{ target: editorTarget, onClose: closeEditor, onSaved: handleSaved }}
                onProfileLoaded={setLoadedProfile}
              />
            </View>
          ) : null}

          {/* SUPPORT & LEGAL */}
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>SUPPORT & LEGAL</Text>
            <RowGroup>
              <MenuRow
                icon={<Mail size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Help & Support"
                description="Common questions and how to contact DormioStay"
                accessibilityLabel="Help and support"
                onPress={() => router.push('/help')}
              />
              <RowDivider />
              <InfoRow
                icon={<Mail size={18} color={t.colors.violet} accessible={false} />}
                iconBg={t.colors.pastelPurple}
                label="Support contact"
                value={SUPPORT_EMAIL}
              />
              <RowDivider />
              <MenuRow
                icon={<LifeBuoy size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Help & Safety Guides"
                description="Support resources and student tips"
                onPress={() => router.push('/help')}
              />
              <RowDivider />
              <MenuRow
                icon={<ShieldCheck size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Privacy & Terms"
                description="Legal notices & policies"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('privacy'))}
              />
            </RowGroup>
          </View>

          {/* POLICIES & GUIDES (keeps every single existing document reachable) */}
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>POLICIES & GUIDES</Text>
            <RowGroup>
              <MenuRow
                icon={<Sparkles size={18} color={t.colors.violet} accessible={false} />}
                iconBg={t.colors.pastelPurple}
                label="How DormioStay Works"
                description="What DormioStay does for students and owners"
                accessibilityLabel="How DormioStay works guide"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('about'))}
              />
              <RowDivider />
              <MenuRow
                icon={<ShieldCheck size={18} color={t.colors.success} accessible={false} />}
                iconBg={t.colors.verifiedBg}
                label="Safety & Student Support"
                description="How to report a problem and what to do in an emergency"
                accessibilityLabel="Safety and student support"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('guidelines'))}
              />
              <RowDivider />
              <MenuRow
                icon={<HelpCircle size={18} color={t.colors.violet} accessible={false} />}
                iconBg={t.colors.pastelPurple}
                label="Frequently Asked Questions"
                description="Searching, visits, rent payments and the Verified badge"
                accessibilityLabel="Frequently asked questions"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('faq'))}
              />
              <RowDivider />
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
                icon={<BadgeCheck size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Verification Policy"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('verification'))}
              />
              <RowDivider />
              <MenuRow
                icon={<Mail size={18} color={t.colors.navy} accessible={false} />}
                iconBg={SLATE_ICON_BG}
                label="Contact"
                accessibilityRole="link"
                onPress={() => router.push(legalRoute('contact'))}
              />
            </RowGroup>
          </View>

          {/* Standalone Sign Out card */}
          {!showGuest ? (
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
          ) : null}

          {/* Development Tools */}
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
                <RowDivider />
                <MenuRow
                  icon={<Compass size={18} color={t.colors.navy} accessible={false} />}
                  iconBg={SLATE_ICON_BG}
                  label="Exit to Explore"
                  onPress={() => router.replace('/')}
                />
              </RowGroup>
            </View>
          ) : null}

          {/* Footer version line */}
          <Text style={styles.footerVersion}>{footerText}</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: CANVAS_BG,
  },
  scroll: { flex: 1, backgroundColor: CANVAS_BG },
  scrollContent: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  hero: {
    backgroundColor: t.colors.navy,
    paddingHorizontal: 14,
    paddingBottom: 46,
    borderBottomLeftRadius: HERO_RADIUS,
    borderBottomRightRadius: HERO_RADIUS,
    overflow: 'hidden',
    gap: 18,
  },
  heroGlow: { position: 'absolute', backgroundColor: 'rgba(109, 74, 255, 0.09)' },
  heroGlowBottom: {
    position: 'absolute',
    bottom: -60,
    left: -30,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(196, 181, 253, 0.14)',
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: t.target,
  },
  // Equal sides keep the title centred whatever the button widths are.
  navSide: { flex: 1, minHeight: t.target, alignItems: 'flex-start', justifyContent: 'center' },
  navSideEnd: { alignItems: 'flex-end' },
  // A full-size target around a smaller circle: Android ignores hitSlop outside the parent.
  navBackTarget: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  navBackCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.26)',
    alignItems: 'center',
    justifyContent: 'center',
  },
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
    backgroundColor: 'rgba(196, 181, 253, 0.24)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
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
  guestHeroBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 2,
  },
  heroAvatarWrap: {
    position: 'relative',
    width: 64,
    height: 64,
  },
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
  heroTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  heroName: {
    fontFamily: t.fonts.bold,
    fontSize: 21,
    lineHeight: 26,
    color: t.colors.surface,
    flexShrink: 1,
  },
  heroEmail: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    lineHeight: 18,
    color: t.colors.brandWordmarkStayDark,
    flexShrink: 1,
  },
  heroSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: 'rgba(224, 215, 255, 0.88)',
    flexShrink: 1,
  },
  heroBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  heroRolePill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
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
    paddingHorizontal: 10,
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
    paddingHorizontal: 10,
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
    marginTop: -30,
  },
  bentoStack: {
    gap: 8,
    marginTop: -30,
  },
  bentoCard: {
    ...tenantCard,
    flex: 1,
    minWidth: 0,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
  bentoCardStacked: {
    // In a column `flex: 1` would shrink the card below its text.
    flex: 0,
    minHeight: t.target,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  bentoCardPressed: {
    backgroundColor: t.colors.pastelPurple,
    transform: [{ scale: 0.98 }],
  },
  bentoIconWell: {
    position: 'relative',
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBadge: {
    position: 'absolute',
    top: -4,
    right: -5,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 3,
    backgroundColor: t.colors.violet,
    borderWidth: 1.5,
    borderColor: t.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBadgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 9.5,
    lineHeight: 12,
    includeFontPadding: false,
    color: t.colors.surface,
  },
  bentoText: { alignItems: 'center', gap: 1 },
  bentoTextStacked: { flex: 1, alignItems: 'flex-start', gap: 1 },
  bentoTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 17,
    flexShrink: 1,
    color: t.colors.navy,
    textAlign: 'center',
  },
  bentoCaption: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    lineHeight: 14,
    flexShrink: 1,
    color: t.colors.slate,
    textAlign: 'center',
  },
  bentoCaptionUnread: {
    fontFamily: t.fonts.bold,
    color: t.colors.violetPressed,
  },
  guestCard: {
    ...tenantCard,
    marginTop: -28,
    borderRadius: 18,
    padding: 18,
    gap: 10,
  },
  guestCardTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 18,
    lineHeight: 24,
    color: t.colors.navy,
  },
  guestCardBody: {
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.slate,
  },
  guestActions: { gap: 10, marginTop: 4 },
  sectionOffsetReset: { marginTop: 0 },
  savedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: -4,
    paddingLeft: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#bbf7d0',
    backgroundColor: t.colors.successBg,
  },
  savedBannerText: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 19,
    color: t.colors.successText,
  },
  savedBannerClose: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exploreBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    // With the body gap, 12pt below the tiles.
    marginTop: -4,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: t.colors.lavender,
    borderWidth: 1,
    borderColor: 'rgba(109, 74, 255, 0.2)',
  },
  exploreBannerWrap: { flexWrap: 'wrap' },
  exploreIconWell: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#8b5cf6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  exploreTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  exploreTextColWrap: { minWidth: 160 },
  exploreTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 19,
    color: t.colors.navy,
  },
  exploreSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.charcoal,
  },
  exploreCta: {
    flexShrink: 0,
    minHeight: 38,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exploreCtaPressed: { backgroundColor: t.colors.violetPressed },
  exploreCtaText: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    lineHeight: 18,
    color: t.colors.surface,
  },
  // Usually empty. The cards that can show here bring back the body gap themselves.
  profileState: { marginTop: -16 },
  sectionBlock: { gap: 8 },
  sectionLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 16,
    letterSpacing: 0.7,
    color: t.colors.slate,
    paddingHorizontal: 4,
  },
  signOutCard: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: '#fff5f5',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  signOutCardPressed: { backgroundColor: '#fee2e2' },
  signOutIconWell: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: RED_ICON_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutText: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 21,
    color: t.colors.errorText,
  },
  dimmed: { opacity: 0.55 },
  footerVersion: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: t.colors.slate,
    textAlign: 'center',
    paddingTop: 4,
  },
});
