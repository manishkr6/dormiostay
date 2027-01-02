import { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, FileQuestion } from 'lucide-react-native';
import { LEGAL_DOCUMENTS } from '../../../legal-content';
import {
  getDocVisual,
  legalDocumentId,
  LegalDocumentContent,
  LegalDocumentLinks,
  legalRoute,
} from '../../src/components/legal-document';
import { StyledPressable } from '../../src/components/styled-pressable';
import { tokens as t } from '../../src/theme';

const CANVAS_BG = '#f5f4fa';

/** Any policy or help document outside signup, which shows them in a modal instead (T-44M). */
export default function LegalDocumentScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const id = legalDocumentId(useLocalSearchParams<{ id?: string | string[] }>().id);
  const visual = id ? getDocVisual(id) : null;
  const HeroIcon = visual?.Icon ?? FileQuestion;

  useEffect(() => {
    setStatusBarStyle('light', true);
    return () => setStatusBarStyle('dark', true);
  }, []);

  return (
    <View key={id ?? 'missing'} style={styles.root}>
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
              <HeroIcon size={20} color={t.colors.surface} accessible={false} />
            </View>
            <View style={styles.heroTextCol}>
              <Text style={styles.heroCategory}>{visual ? visual.category : 'Not Found'}</Text>
              <Text accessibilityRole="header" style={styles.heroTitle}>
                {id ? LEGAL_DOCUMENTS[id].title : 'Page not found'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          {id ? (
            <LegalDocumentContent id={id} />
          ) : (
            <View style={styles.notFoundCard}>
              <Text style={styles.notFoundText}>
                We couldn’t find that page. Choose one of the pages below.
              </Text>
            </View>
          )}

          <View style={styles.moreSection}>
            <Text accessibilityRole="header" style={styles.sectionLabel}>
              Policies and help
            </Text>
            <LegalDocumentLinks
              exclude={id ?? undefined}
              onOpen={(next) => router.push(legalRoute(next))}
            />
          </View>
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
    paddingBottom: 24,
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
  heroCategory: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 16,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: 'rgba(224, 215, 255, 0.86)',
  },
  heroTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 22,
    lineHeight: 28,
    color: t.colors.surface,
    letterSpacing: -0.2,
  },
  body: {
    paddingHorizontal: 12,
    paddingTop: 14,
    gap: 16,
  },
  notFoundCard: {
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    padding: 16,
  },
  notFoundText: {
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: t.colors.charcoal,
  },
  moreSection: { gap: 8 },
  sectionLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: t.colors.slate,
    paddingHorizontal: 2,
  },
});
