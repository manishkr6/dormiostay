import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Building2 } from 'lucide-react-native';
import { useOptionalAuth } from '../providers/auth-context';
import { tokens as t } from '../theme';

/** One account has one role, so a signed-in student is told how to list instead of sent to sign-up. */
export function HomeOwnerCta() {
  const router = useRouter();
  const role = useOptionalAuth()?.user?.role;
  const [pressed, setPressed] = useState(false);
  const [explained, setExplained] = useState(false);
  const owner = role === 'owner';
  const label = owner ? 'Workspace' : 'List Stay';

  const onPress = () => {
    if (owner) router.push('/owner');
    else if (role) setExplained(true);
    else router.push({ pathname: '/auth/signup', params: { role: 'owner' } });
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.icon}>
          <Building2 size={22} color={t.colors.violet} accessible={false} />
        </View>
        <View style={styles.text}>
          <Text style={styles.title}>Have a PG or hostel?</Text>
          {(owner
            ? ['Manage your listings and visit requests']
            : ['Submit listing for review', 'Separate owner account required']
          ).map((line) => (
            <Text key={line} style={styles.subtitle}>
              {line}
            </Text>
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          hitSlop={4}
          onPress={onPress}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          style={[styles.button, pressed ? { opacity: 0.75 } : null]}
        >
          <Text style={styles.buttonText}>{label}</Text>
        </Pressable>
      </View>
      {explained && !owner && role && (
        <Text style={styles.note} accessibilityLiveRegion="polite">
          You are signed in as a student. Sign out, then register as a property owner with a
          different email address.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 14,
    padding: 13,
    gap: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#dfd8f7',
    backgroundColor: '#f2effb',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: '#e4dcfc',
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontFamily: t.fonts.bold, fontSize: 15, lineHeight: 20, color: t.colors.navy },
  subtitle: { fontFamily: t.fonts.body, fontSize: 11.5, lineHeight: 16, color: '#475569' },
  button: {
    minHeight: 40,
    flexShrink: 0,
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: t.colors.violet,
  },
  buttonText: { fontFamily: t.fonts.bold, fontSize: 13, color: t.colors.surface },
  note: { fontFamily: t.fonts.medium, fontSize: 12, lineHeight: 18, color: t.colors.navy },
});
