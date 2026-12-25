import { Fragment, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter, type Href } from 'expo-router';
import { tokens as t } from '../theme';
import { legalRoute } from './legal-document';

const LINKS: readonly { label: string; href: Href }[] = [
  { label: 'About', href: legalRoute('about') },
  { label: 'Help', href: '/help' },
  { label: 'Privacy', href: legalRoute('privacy') },
  { label: 'Terms', href: legalRoute('terms') },
];

function FooterLink({ label, onPress }: { label: string; onPress: () => void }) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.link, pressed ? { opacity: 0.6 } : null]}
    >
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

export function HomeFooter() {
  const router = useRouter();
  const version = Constants.expoConfig?.version;
  return (
    <View style={styles.footer}>
      <View style={styles.links}>
        {LINKS.map(({ label, href }, index) => (
          <Fragment key={label}>
            {index > 0 && (
              <Text style={styles.text} accessible={false} importantForAccessibility="no">
                ·
              </Text>
            )}
            <FooterLink label={label} onPress={() => router.push(href)} />
          </Fragment>
        ))}
      </View>
      {version ? <Text style={styles.version}>Version {version}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { alignItems: 'center', marginTop: 14, paddingHorizontal: 20 },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
  },
  link: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  text: { fontFamily: t.fonts.medium, fontSize: 13, lineHeight: 18, color: t.colors.slate },
  version: { fontFamily: t.fonts.body, fontSize: 11, lineHeight: 16, color: t.colors.slate },
});
