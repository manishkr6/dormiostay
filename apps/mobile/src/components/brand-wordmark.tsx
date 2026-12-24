import React from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { tokens as t } from '../theme';
import dormioStayLogo from '../../assets/dormiostay-logo.png';

export type BrandWordmarkVariant = 'light' | 'dark';
export type BrandWordmarkSize = 'sm' | 'md' | 'lg';

export interface BrandWordmarkProps {
  variant?: BrandWordmarkVariant;
  size?: BrandWordmarkSize;
  showLogo?: boolean;
  showPeriod?: boolean;
  style?: StyleProp<TextStyle>;
}

const FONT_SIZES: Record<BrandWordmarkSize, number> = {
  sm: 18,
  md: 22,
  lg: 32,
};

export function BrandWordmark({
  variant = 'light',
  size = 'md',
  showLogo = false,
  showPeriod = false,
  style,
}: BrandWordmarkProps) {
  const dormioColor =
    variant === 'dark' ? t.colors.brandWordmarkDormioDark : t.colors.brandWordmarkDormioLight;
  const stayColor =
    variant === 'dark' ? t.colors.brandWordmarkStayDark : t.colors.brandWordmarkStayLight;
  const fontSize = FONT_SIZES[size];

  const textNode = (
    <Text
      accessibilityLabel="DormioStay"
      maxFontSizeMultiplier={1.3} // a logo: it must not break in the middle of the name
      style={[styles.base, { fontSize, lineHeight: Math.round(fontSize * 1.2) }, style]}
    >
      <Text style={{ color: dormioColor }}>Dormio</Text>
      <Text style={{ color: stayColor }}>{showPeriod ? 'Stay.' : 'Stay'}</Text>
    </Text>
  );

  if (!showLogo) {
    return textNode;
  }

  return (
    <View style={styles.row}>
      <Image
        source={dormioStayLogo}
        style={styles.logo}
        resizeMode="contain"
        accessibilityLabel="DormioStay logo"
      />
      {textNode}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logo: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  base: {
    fontFamily: t.fonts.heading,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
});
