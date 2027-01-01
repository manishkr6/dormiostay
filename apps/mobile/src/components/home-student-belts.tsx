import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import featuredStay2 from '../../assets/featured-stay-2.jpg';
import featuredStay3 from '../../assets/featured-stay-3.jpg';
import heroMountain from '../../assets/hero-mountain.jpg';
import sikkimHills from '../../assets/sikkim-auth-bg.webp';
import { tokens as t } from '../theme';
import { HomeSectionHeader } from './home-section-header';
import { StyledPressable } from './styled-pressable';

/** All 7 student belts rendered as horizontal photo cards using real bundled imagery. */
const STUDENT_BELTS: readonly {
  area: string;
  campus?: string;
  image: number;
  position?: { top?: `${number}%`; left?: `${number}%` };
}[] = [
  {
    area: 'Tadong',
    campus: 'Sikkim Univ.',
    image: sikkimHills as number,
    position: { top: '38%', left: '50%' },
  },
  {
    area: 'Majitar',
    campus: 'SMIT',
    image: heroMountain as number,
    position: { top: '42%', left: '50%' },
  },
  {
    area: 'Rangpo',
    image: featuredStay2 as number,
    position: { top: '50%', left: '50%' },
  },
  {
    area: 'Deorali',
    image: featuredStay3 as number,
    position: { top: '50%', left: '50%' },
  },
  {
    area: 'Sichey',
    image: heroMountain as number,
    position: { top: '20%', left: '14%' },
  },
  {
    area: 'Ranipool',
    image: sikkimHills as number,
    position: { top: '25%', left: '84%' },
  },
  {
    area: 'MG Marg',
    image: featuredStay2 as number,
    position: { top: '35%', left: '90%' },
  },
];

export function HomeStudentBelts({ onOpenArea }: { onOpenArea: (name: string) => void }) {
  return (
    <View style={styles.section}>
      <HomeSectionHeader title="Browse by Student Belt" />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.photoRow}
      >
        {STUDENT_BELTS.map(({ area, campus, image, position }) => {
          const gradientId = `belt-${area.replace(/\s+/g, '-')}`;
          return (
            <StyledPressable
              key={area}
              accessibilityRole="button"
              accessibilityLabel={`Browse stays in ${area}${campus ? `, near ${campus}` : ''}`}
              onPress={() => onOpenArea(area)}
              style={styles.photoCard}
              pressedStyle={styles.pressed}
            >
              <Image
                source={image}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                {...(position ? { contentPosition: position } : {})}
                accessible={false}
              />
              <Svg
                style={StyleSheet.absoluteFill}
                width="100%"
                height="100%"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                pointerEvents="none"
              >
                <Defs>
                  <LinearGradient
                    id={gradientId}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="100"
                    gradientUnits="userSpaceOnUse"
                  >
                    <Stop offset="0" stopColor="#1e1b4b" stopOpacity={0.04} />
                    <Stop offset="0.48" stopColor="#1e1b4b" stopOpacity={0.28} />
                    <Stop offset="1" stopColor="#1e1b4b" stopOpacity={0.88} />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradientId})`} />
              </Svg>
              <View style={styles.photoText}>
                <Text style={styles.photoArea} numberOfLines={1}>
                  {area}
                </Text>
                {campus ? (
                  <Text style={styles.photoCampus} numberOfLines={1}>
                    {campus}
                  </Text>
                ) : null}
              </View>
            </StyledPressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 14, gap: 10 },
  pressed: { opacity: 0.8 },
  photoRow: {
    paddingHorizontal: 16,
    gap: 10,
  },
  photoCard: {
    width: 142,
    height: 110,
    borderRadius: 16,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    backgroundColor: t.colors.navy,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 3,
  },
  photoText: {
    paddingHorizontal: 11,
    paddingBottom: 10,
    gap: 1,
  },
  photoArea: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.surface,
  },
  photoCampus: {
    fontFamily: t.fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.brandWordmarkStayDark,
  },
});
