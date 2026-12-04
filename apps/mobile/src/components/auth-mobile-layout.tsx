import React, { type ReactNode } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { BrandWordmark } from './brand-wordmark';
import { tokens as t } from '../theme';
import sikkimAuthBg from '../../assets/sikkim-auth-bg.webp';
import dormioStayLogo from '../../assets/dormiostay-logo.png';

export type AuthMobileLayoutVariant = 'login' | 'signup' | 'compact';

export interface AuthMobileLayoutProps {
  variant?: AuthMobileLayoutVariant;
  heading?: ReactNode;
  title?: string;
  subtitle: string;
  onBackHome?: () => void;
  children: ReactNode;
}

export function AuthMobileLayout({
  variant = 'login',
  heading,
  title,
  subtitle,
  onBackHome,
  children,
}: AuthMobileLayoutProps) {
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const router = useRouter();
  const headerMinHeight = variant === 'login' ? 210 : 172;
  const bgHeight = Math.round(screenWidth * (1024 / 758));

  const handleBack = () => {
    if (onBackHome) {
      onBackHome();
    } else {
      router.replace('/');
    }
  };

  const headerHeight = headerMinHeight + insets.top;

  return (
    <View style={styles.flex}>
      {/* Fixed Scenic Sikkim Upper Header (stays pinned behind the scrolling sheet) */}
      <View
        style={[
          styles.scenicHeader,
          {
            height: headerHeight,
            paddingTop: Math.max(insets.top + 14, 28),
          },
        ]}
      >
        <Image
          source={sikkimAuthBg}
          resizeMode="cover"
          style={[styles.scenicBgImage, { width: screenWidth, height: bgHeight }]}
          accessible={false}
        />
        <View aria-hidden style={styles.scenicScrim} />
        <View style={styles.brandRow}>
          <Image
            source={dormioStayLogo}
            style={styles.headerLogo}
            resizeMode="contain"
            accessibilityLabel="DormioStay logo"
          />
          <View style={styles.brandTextCol}>
            <BrandWordmark variant="dark" size="md" />
            <Text style={styles.headerTagline}>PGs · Hostels · Co-living</Text>
          </View>
        </View>
      </View>

      {/* Scrollable Warm Ivory Rounded Sheet (slides up over the fixed scenic header) */}
      <KeyboardAvoidingView
        style={styles.overlayFlex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingTop: headerHeight - 24 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 24, 32) }]}>
            <Pressable
              onPress={handleBack}
              accessibilityRole="button"
              accessibilityLabel="Back to Home"
              hitSlop={8}
              style={styles.backButton}
            >
              <ArrowLeft size={16} color={t.colors.violet} accessible={false} />
              <Text style={styles.backText}>Back to Home</Text>
            </Pressable>

            <View style={styles.titleBlock}>
              <View style={styles.logoBadge}>
                <Image
                  source={dormioStayLogo}
                  style={styles.badgeLogo}
                  resizeMode="contain"
                  accessible={false}
                />
              </View>

              {heading ?? <Text style={styles.title}>{title}</Text>}
              <Text style={styles.subtitle}>{subtitle}</Text>
            </View>

            <View style={styles.body}>{children}</View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: t.colors.ivory,
  },
  overlayFlex: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scroll: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    flexGrow: 1,
  },
  sheet: {
    flex: 1,
    backgroundColor: t.colors.ivory,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 18,
  },
  scenicHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 22,
    paddingBottom: 42,
    justifyContent: 'flex-start',
    backgroundColor: t.colors.indigo,
    overflow: 'hidden',
  },
  scenicBgImage: {
    position: 'absolute',
    top: -32,
    left: 0,
  },
  scenicScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 16, 38, 0.34)',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerLogo: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  brandTextCol: {
    gap: 2,
  },
  headerTagline: {
    fontFamily: t.fonts.medium,
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.9)',
    letterSpacing: 0.3,
  },
  backButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingVertical: 8,
    paddingRight: 12,
  },
  backText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.violet,
  },
  pressed: {
    opacity: 0.72,
  },
  titleBlock: {
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 22,
  },
  logoBadge: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  badgeLogo: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  title: {
    fontFamily: t.fonts.heading,
    fontSize: 28,
    lineHeight: 34,
    color: t.colors.charcoal,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 6,
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.slate,
    textAlign: 'center',
  },
  body: {
    width: '100%',
  },
});
