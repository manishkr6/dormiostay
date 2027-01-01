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

const AVATAR = 42;

/** Photo, or initials from the profile name. An email address is never shown as a name. */
function AccountButton({ dark = false }: { dark?: boolean }) {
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
      style={[
        signedIn
          ? [styles.avatar, dark && styles.avatarDark]
          : [styles.signIn, dark && styles.signInDark],
        pressed ? styles.pressed : null,
      ]}
    >
      {!signedIn ? (
        <Text style={[styles.signInText, dark && styles.signInTextDark]}>Sign in</Text>
      ) : photo && !failed ? (
        <Image
          source={{ uri: photo }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          accessible={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <Text maxFontSizeMultiplier={1.3} style={[styles.initials, dark && styles.initialsDark]}>
          {initials || 'Me'}
        </Text>
      )}
    </Pressable>
  );
}

export interface HomeTopBarProps {
  areaLabel: string;
  onOpenArea: () => void;
  /** Dark photo-hero treatment uses the light-on-dark two-colour wordmark. */
  variant?: 'light' | 'dark';
}

export function HomeTopBar({ areaLabel, onOpenArea, variant = 'light' }: HomeTopBarProps) {
  const [pressed, setPressed] = useState(false);
  const dark = variant === 'dark';
  return (
    <View style={styles.bar}>
      <View style={[styles.logoWrap, dark && styles.logoWrapDark]}>
        <LocalImage
          source={dormioStayLogo}
          style={styles.logo}
          resizeMode="contain"
          accessibilityLabel="DormioStay logo"
        />
      </View>
      <View style={styles.brand}>
        <BrandWordmark variant={dark ? 'dark' : 'light'} size="md" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Area: ${areaLabel}`}
          accessibilityHint="Choose another area"
          hitSlop={{ top: 6, bottom: 18, left: 8, right: 8 }}
          onPress={onOpenArea}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          style={[styles.area, dark && styles.areaDark, pressed ? styles.pressed : null]}
        >
          <MapPin
            size={12.5}
            color={dark ? t.colors.brandWordmarkStayDark : t.colors.violet}
            accessible={false}
          />
          <Text style={[styles.areaText, dark && styles.areaTextDark]} numberOfLines={1}>
            {areaLabel}
          </Text>
          <ChevronDown
            size={13.5}
            color={dark ? 'rgba(255,255,255,0.85)' : t.colors.slate}
            accessible={false}
          />
        </Pressable>
      </View>
      <View style={styles.action}>
        <AccountButton dark={dark} />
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
    <View style={[styles.compact, { top: 0, paddingTop: top }]} testID="home-compact-bar">
      <View style={styles.compactInner}>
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
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 6,
  },
  logoWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoWrapDark: {
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(30,27,75,0.5)',
  },
  logo: { width: 40, height: 40 },
  brand: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 2 },
  area: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 24,
  },
  areaDark: {
    paddingHorizontal: 9,
    paddingVertical: 2.5,
    borderRadius: 999,
    backgroundColor: 'rgba(30,27,75,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  areaText: { flexShrink: 1, fontFamily: t.fonts.medium, fontSize: 12.5, color: '#475569' },
  areaTextDark: { color: t.colors.surface },
  action: { flexShrink: 0 },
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
  avatarDark: {
    borderColor: 'rgba(255,255,255,0.42)',
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  initials: { fontFamily: t.fonts.bold, fontSize: 14.5, color: t.colors.navy },
  initialsDark: { color: t.colors.surface },
  signIn: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: t.colors.navy,
  },
  signInDark: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.38)',
  },
  signInText: { fontFamily: t.fonts.bold, fontSize: 13.5, color: t.colors.surface },
  signInTextDark: { color: t.colors.surface },
  pressed: { opacity: 0.72 },
  compact: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e8e5f3',
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 5,
    elevation: 3,
    backgroundColor: t.colors.surface,
  },
  compactInner: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 20,
    paddingRight: 10,
  },
  compactArea: { flex: 1, fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.navy },
  compactSearch: {
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
