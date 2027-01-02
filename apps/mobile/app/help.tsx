import { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, ChevronLeft, LifeBuoy } from 'lucide-react-native';
import { LEGAL_DOCUMENTS } from '../../legal-content';
import {
  LegalDocumentContent,
  LegalDocumentLinks,
  legalRoute,
  SupportEmail,
} from '../src/components/legal-document';
import { StyledPressable } from '../src/components/styled-pressable';
import { tokens as t } from '../src/theme';

const CANVAS_BG = '#f5f4fa';

export default function HelpScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    setStatusBarStyle('light', true);
    return () => setStatusBarStyle('dark', true);
  }, []);

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 28 }]}
        bounces={false}
      >
        {/* Solid Deep Navy curved hero */}
        <View style={[styles.hero, { paddingTop: insets.top + 8 }]}>
          <View style={styles.navRow}>
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={() => router.back()}
              style={styles.circleBtn}
              pressedStyle={styles.pressed}
            >
              <ChevronLeft size={20} color={t.colors.surface} accessible={false} />
            </StyledPressable>
          </View>

          <View style={styles.heroHeader}>
            <View style={styles.heroIconWell}>
              <LifeBuoy size={22} color={t.colors.surface} accessible={false} />
            </View>
            <View style={styles.heroTextCol}>
              <Text accessibilityRole="header" style={styles.heroTitle}>
                Help & Support
              </Text>
              <Text style={styles.heroSubtitle}>Answers for students and property owners</Text>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          {/* Overlapping Contact Support Card */}
          <View style={styles.contactCard}>
            <View style={styles.contactHeader}>
              <Text accessibilityRole="header" style={styles.cardHeading}>
                Contact Support
              </Text>
              <Text style={styles.cardSub}>
                Need help with your account or have a safety concern?
              </Text>
            </View>
            <SupportEmail />
          </View>

          {/* FAQ Section */}
          <View style={styles.sectionBlock}>
            <Text accessibilityRole="header" style={styles.sectionLabel}>
              {LEGAL_DOCUMENTS.faq.title}
            </Text>
            <LegalDocumentContent id="faq" />
          </View>

          {/* Other Policies and Guides */}
          <View style={styles.sectionBlock}>
            <Text accessibilityRole="header" style={styles.sectionLabel}>
              Policies and guides
            </Text>
            <LegalDocumentLinks exclude="faq" onOpen={(id) => router.push(legalRoute(id))} />
          </View>

          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Back to Explore"
            onPress={() => router.back()}
            style={styles.backButton}
            pressedStyle={styles.backButtonPressed}
          >
            <ArrowLeft size={16} color={t.colors.navy} accessible={false} />
            <Text style={styles.backButtonText}>Back to Explore</Text>
          </StyledPressable>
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
    paddingBottom: 38,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    gap: 14,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
  },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.72 },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 2,
  },
  heroIconWell: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTextCol: { flex: 1, gap: 2 },
  heroTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 24,
    lineHeight: 30,
    color: t.colors.surface,
    letterSpacing: -0.3,
  },
  heroSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: 'rgba(224, 215, 255, 0.88)',
  },
  body: {
    paddingHorizontal: 12,
    gap: 16,
  },
  contactCard: {
    marginTop: -22,
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    padding: 15,
    gap: 12,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  contactHeader: { gap: 3 },
  cardHeading: {
    fontFamily: t.fonts.bold,
    fontSize: 17,
    lineHeight: 22,
    color: t.colors.navy,
  },
  cardSub: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: t.colors.slate,
  },
  sectionBlock: { gap: 8 },
  sectionLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: t.colors.slate,
    paddingHorizontal: 2,
  },
  backButton: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: '#d8d4e8',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  backButtonPressed: { backgroundColor: t.colors.pastelPurple },
  backButtonText: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 20,
    color: t.colors.navy,
  },
});
