import React from 'react';
import { View, Text, Image, StyleSheet, ScrollView, Pressable, Dimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Line } from 'react-native-svg';
import { Search } from 'lucide-react-native';
import { useSession } from '../src/providers/session-context';
import { LegalFooterLinks, legalRoute } from '../src/components/legal-document';
import { BrandWordmark } from '../src/components/brand-wordmark';
import dormioStayLogo from '../assets/dormiostay-logo.png';
import welcomeHeroImage from '../assets/welcome-hero.png';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { setHasSeenWelcome } = useSession();

  const handleGetStarted = () => {
    void setHasSeenWelcome(true);
    router.push('/auth/signup');
  };

  const handleExplore = async () => {
    await setHasSeenWelcome(true);
    router.replace('/');
  };

  const handleSignIn = () => {
    void setHasSeenWelcome(true);
    router.push('/auth/login');
  };

  // Compute full-width hero height based on natural 905:768 aspect ratio (~1.178)
  const heroHeight = Math.round((SCREEN_WIDTH * 768) / 905);

  return (
    <View style={styles.root}>
      {/* 1. Top-Left Decorative Lavender Waves (Soft organic curve matching approved target) */}
      <View style={styles.topLeftWaveContainer} pointerEvents="none">
        <Svg width={180} height={140} viewBox="0 0 180 140" fill="none">
          {/* Layer 1: Outer soft lavender curve */}
          <Path
            d="M0 0 L150 0 C120 32 80 62 40 92 C18 106 0 115 0 115 Z"
            fill="#EDE9FE"
            opacity={0.85}
          />
          {/* Layer 2: Inner accent lavender curve */}
          <Path d="M0 0 L90 0 C70 24 45 44 20 60 C8 68 0 72 0 72 Z" fill="#DDD6FE" opacity={0.7} />
        </Svg>
      </View>

      {/* 2. Bottom Decorative Layered Lavender Waves (Subtle rolling wave crests behind Sign In) */}
      <View style={styles.bottomWavesContainer} pointerEvents="none">
        <Svg width="100%" height={100} viewBox="0 0 390 100" preserveAspectRatio="none" fill="none">
          {/* Layer 1: Background soft lavender wave crest */}
          <Path
            d="M0 55 C30 42 60 42 95 52 C145 64 210 70 270 66 C325 62 365 50 390 56 L390 100 L0 100 Z"
            fill="#EDE9FE"
            opacity={0.75}
          />
          {/* Layer 2: Foreground soft purple wave crest */}
          <Path
            d="M0 70 C30 56 60 56 100 68 C150 82 215 86 275 80 C330 74 365 54 390 64 L390 100 L0 100 Z"
            fill="#DDD6FE"
            opacity={0.65}
          />
        </Svg>
      </View>

      {/* 3. Main Scrollable Content */}
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top + 6, 18),
            paddingBottom: Math.max(insets.bottom + 14, 24),
          },
        ]}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {/* Brand Header */}
        <View style={styles.headerSection}>
          <View style={styles.logoWrapper}>
            <Image
              source={dormioStayLogo}
              style={styles.logoImage}
              resizeMode="contain"
              accessibilityLabel="DormioStay Logo"
            />
          </View>

          {/* Wordmark */}
          <View style={styles.wordmarkRow}>
            <BrandWordmark variant="light" size="lg" />
          </View>

          {/* Tagline with hairline dividers */}
          <View style={styles.taglineWrapper}>
            <View style={styles.taglineLine} />
            <Text style={styles.taglineText}>PGs • Hostels • Co-living</Text>
            <View style={styles.taglineLine} />
          </View>
        </View>

        {/* Headline & Supporting Description */}
        <View style={styles.headlineSection}>
          <Text style={styles.headlineRow1}>Find your</Text>
          <View style={styles.headlineRow2}>
            <Text style={styles.headlineRow1}>perfect </Text>
            <View style={styles.stayWrapper}>
              <Text style={styles.headlineStay}>stay.</Text>
              {/* Curved orange smile underline */}
              <View style={styles.smileUnderlineWrapper}>
                <Svg width={72} height={12} viewBox="0 0 72 12" fill="none">
                  <Path
                    d="M2 3C22 11 50 11 70 3"
                    stroke="#EA580C"
                    strokeWidth={3.2}
                    strokeLinecap="round"
                  />
                </Svg>
              </View>
              {/* Three radiant spark marks */}
              <View style={styles.sparkWrapper}>
                <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
                  <Line
                    x1="6"
                    y1="18"
                    x2="10"
                    y2="6"
                    stroke="#F97316"
                    strokeWidth={2.8}
                    strokeLinecap="round"
                  />
                  <Line
                    x1="12"
                    y1="17"
                    x2="16"
                    y2="5"
                    stroke="#F97316"
                    strokeWidth={2.8}
                    strokeLinecap="round"
                  />
                  <Line
                    x1="18"
                    y1="16"
                    x2="22"
                    y2="4"
                    stroke="#F97316"
                    strokeWidth={2.8}
                    strokeLinecap="round"
                  />
                </Svg>
              </View>
            </View>
          </View>

          <Text style={styles.supportingText}>
            Discover verified PGs, hostels and student stays near your campus.
          </Text>
        </View>

        {/* 4. Full-Width Seamless Hero Artwork (No card box, no borders, natural blend) */}
        <View style={[styles.heroFullWidthWrapper, { height: heroHeight }]}>
          <Image
            source={welcomeHeroImage}
            style={styles.heroFullWidthImage}
            resizeMode="cover"
            accessibilityLabel="Scenic Sikkim Himalayan student accommodation terrace in Gangtok"
          />
        </View>

        {/* 5. Action Buttons & Sign-In Link */}
        <View style={styles.actionContainer}>
          {/* Primary CTA: Get Started */}
          <Pressable
            onPress={handleGetStarted}
            accessibilityRole="button"
            accessibilityLabel="Get Started"
            style={styles.buttonTouchTarget}
          >
            {({ pressed }) => (
              <View style={[styles.primaryButton, pressed && styles.primaryButtonPressed]}>
                <Text style={styles.primaryButtonText}>Get Started →</Text>
              </View>
            )}
          </Pressable>

          {/* Secondary CTA: Explore Stays */}
          <Pressable
            onPress={handleExplore}
            accessibilityRole="button"
            accessibilityLabel="Explore Stays"
            style={styles.buttonTouchTarget}
          >
            {({ pressed }) => (
              <View style={[styles.secondaryButton, pressed && styles.secondaryButtonPressed]}>
                <Search size={18} color="#6D28D9" strokeWidth={2.4} style={styles.searchIcon} />
                <Text style={styles.secondaryButtonText}>Explore Stays</Text>
              </View>
            )}
          </Pressable>

          {/* Sign In link (positioned cleanly over bottom lavender waves) */}
          <Pressable
            style={styles.signInWrapper}
            onPress={handleSignIn}
            accessibilityRole="button"
            accessibilityLabel="Already have an account? Sign In"
          >
            <Text style={styles.signInPrompt}>
              Already have an account? <Text style={styles.signInAction}>Sign In</Text>
            </Text>
          </Pressable>
          <LegalFooterLinks onOpen={(id) => router.push(legalRoute(id))} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F5F3FF',
  },
  topLeftWaveContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 180,
    height: 140,
    zIndex: 0,
  },
  bottomWavesContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 100,
    zIndex: 0,
  },
  scrollContent: {
    alignItems: 'center',
    flexGrow: 1,
    justifyContent: 'space-between',
    zIndex: 1,
  },
  headerSection: {
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  logoWrapper: {
    width: 82,
    height: 82,
    marginBottom: 6,
    shadowColor: '#6D28D9',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 3,
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 4,
  },
  wordmarkDormio: {
    fontSize: 27,
    fontWeight: '800',
    color: '#1E1B4B',
    letterSpacing: -0.5,
  },
  wordmarkStay: {
    fontSize: 27,
    fontWeight: '800',
    color: '#EA580C',
    letterSpacing: -0.5,
  },
  taglineWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 220,
    marginTop: 2,
  },
  taglineLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#C4B5FD',
  },
  taglineText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4338CA',
    marginHorizontal: 8,
    letterSpacing: 0.3,
  },
  headlineSection: {
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 8,
  },
  headlineRow1: {
    fontSize: 32,
    fontWeight: '800',
    color: '#1E1B4B',
    letterSpacing: -0.8,
    textAlign: 'center',
  },
  headlineRow2: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -2,
  },
  stayWrapper: {
    position: 'relative',
    alignItems: 'center',
  },
  headlineStay: {
    fontSize: 32,
    fontWeight: '800',
    color: '#EA580C',
    letterSpacing: -0.8,
  },
  smileUnderlineWrapper: {
    position: 'absolute',
    bottom: -6,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  sparkWrapper: {
    position: 'absolute',
    top: -12,
    right: -24,
  },
  supportingText: {
    fontSize: 14,
    color: '#4B5563',
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 8,
    maxWidth: 290,
  },
  heroFullWidthWrapper: {
    width: '100%',
    marginTop: -2,
    marginBottom: 4,
  },
  heroFullWidthImage: {
    width: '100%',
    height: '100%',
  },
  actionContainer: {
    width: '100%',
    maxWidth: 380,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 12,
  },
  buttonTouchTarget: {
    width: '100%',
  },
  primaryButton: {
    width: '100%',
    height: 52,
    borderRadius: 26,
    backgroundColor: '#6D28D9',
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    shadowColor: '#6D28D9',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 4,
  },
  primaryButtonPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.985 }],
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  secondaryButton: {
    width: '100%',
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#7C3AED',
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  secondaryButtonPressed: {
    backgroundColor: '#FAF5FF',
    opacity: 0.9,
    transform: [{ scale: 0.985 }],
  },
  searchIcon: {
    marginRight: 8,
  },
  secondaryButtonText: {
    color: '#6D28D9',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  signInWrapper: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginTop: 2,
  },
  signInPrompt: {
    fontSize: 14,
    color: '#4B5563',
    fontWeight: '500',
  },
  signInAction: {
    color: '#1E1B4B',
    fontWeight: '700',
    textDecorationLine: 'underline',
    textDecorationColor: '#EA580C',
  },
});
