import { useState } from 'react';
import { Image as LocalImage, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronDown, MapPin, Search } from 'lucide-react-native';
import dormioStayLogo from '../../assets/dormiostay-logo.png';
import { useOptionalAuth } from '../providers/auth-context';
import { tokens as t } from '../theme';
import { BrandWordmark } from './brand-wordmark';
import { publicImageUri } from './public-property-card';

const AVATAR = 44;

/** Photo, or initials from the profile name. An email address is never shown as a name. */
function AccountButton() {
  const router = useRouter();
  const auth = useOptionalAuth();
  const [pressed, setPressed] = useState(false);
  const [failed, setFailed] = useState(false);
  const signedIn = Boolean(auth?.user);
  const names = auth?.profile?.full_name.trim().split(/\s+/).filter(Boolean) ?? [];
  const initials = [names[0], names.length > 1 ? names[names.length - 1] : undefined]
    .map((name) => (name ? Array.from(name)[0] : ''))
    .join('')
    .toUpperCase();
  const photo = publicImageUri(auth?.profile?.avatar_url, AVATAR * 3);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={signedIn ? 'Your profile' : 'Sign in'}
      hitSlop={4}
      onPress={() =>
        router.push(
          !signedIn
            ? '/auth/login'
            : auth?.user?.role === 'owner'
              ? '/owner/account'
              : '/tenant/profile',
        )
      }
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[signedIn ? styles.avatar : styles.signIn, pressed ? styles.pressed : null]}
    >
      {!signedIn ? (
        <Text style={styles.signInText}>Sign in</Text>
      ) : photo && !failed ? (
        <Image
          source={{ uri: photo }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          accessible={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <Text maxFontSizeMultiplier={1.3} style={styles.initials}>
          {initials || 'Me'}
        </Text>
      )}
    </Pressable>
  );
}

export interface HomeTopBarProps {
  areaLabel: string;
  onOpenArea: () => void;
}

export function HomeTopBar({ areaLabel, onOpenArea }: HomeTopBarProps) {
  const [pressed, setPressed] = useState(false);
  return (
    <View style={styles.bar}>
      <LocalImage
        source={dormioStayLogo}
        style={styles.logo}
        resizeMode="contain"
        accessibilityLabel="DormioStay logo"
      />
      <View style={styles.brand}>
        <BrandWordmark variant="light" size="md" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Area: ${areaLabel}`}
          accessibilityHint="Choose another area"
          hitSlop={{ top: 6, bottom: 18, left: 8, right: 8 }}
          onPress={onOpenArea}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          style={[styles.area, pressed ? styles.pressed : null]}
        >
          <MapPin size={13} color={t.colors.violet} accessible={false} />
          <Text style={styles.areaText} numberOfLines={1}>
            {areaLabel}
          </Text>
          <ChevronDown size={14} color={t.colors.slate} accessible={false} />
        </Pressable>
      </View>
      <View style={styles.action}>
        <AccountButton />
      </View>
    </View>
  );
}

/** Replaces the top bar once it has scrolled away. Opaque: without a blur package, text would show through. */
export function HomeCompactBar({
  top,
  areaLabel,
  onOpenSearch,
}: {
  top: number;
  areaLabel: string;
  onOpenSearch: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <View style={[styles.compact, { top }]} testID="home-compact-bar">
      <BrandWordmark variant="light" size="sm" />
      <Text style={styles.compactArea} numberOfLines={1}>
        • {areaLabel}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Search"
        onPress={onOpenSearch}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[styles.compactSearch, pressed ? styles.pressed : null]}
      >
        <Search size={20} color={t.colors.navy} accessible={false} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  logo: { width: 42, height: 42 },
  brand: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  area: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 24 },
  areaText: { flexShrink: 1, fontFamily: t.fonts.medium, fontSize: 13, color: '#475569' },
  action: { flexShrink: 0 }, // large text wraps the brand instead of pushing the button away
  avatar: {
    width: AVATAR,
    height: AVATAR,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AVATAR / 2,
    borderWidth: 1,
    borderColor: '#ddd6fe',
    backgroundColor: t.colors.lavender,
  },
  initials: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.navy },
  signIn: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: t.colors.navy,
  },
  signInText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.surface },
  pressed: { opacity: 0.7 },
  compact: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 10,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 20,
    paddingRight: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e8e5f3',
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 5,
    elevation: 3,
    backgroundColor: t.colors.surface,
  },
  compactArea: { flex: 1, fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.navy },
  compactSearch: {
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
