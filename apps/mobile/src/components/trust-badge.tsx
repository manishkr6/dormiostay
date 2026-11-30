import { Text, View, StyleSheet } from 'react-native';
import { CheckCircle2, ShieldCheck, Sparkles, MapPin } from 'lucide-react-native';
import { tokens as t } from '../theme';

export type TrustBadgeKind = 'verified' | 'featured' | 'safety' | 'campus';

export interface TrustBadgeProps {
  kind: TrustBadgeKind;
  label?: string;
}

export function TrustBadge({ kind, label }: TrustBadgeProps) {
  switch (kind) {
    case 'verified':
      return (
        <View style={[styles.badge, styles.verifiedBg]}>
          <CheckCircle2 size={13} color={t.colors.successText} />
          <Text style={[styles.label, { color: t.colors.successText }]}>{label ?? 'Verified'}</Text>
        </View>
      );
    case 'featured':
      return (
        <View style={[styles.badge, styles.featuredBg]}>
          <Sparkles size={13} color={t.colors.violet} />
          <Text style={[styles.label, { color: t.colors.violet }]}>{label ?? 'Featured'}</Text>
        </View>
      );
    case 'safety':
      return (
        <View style={[styles.badge, styles.safetyBg]}>
          <ShieldCheck size={13} color={t.colors.indigo} />
          <Text style={[styles.label, { color: t.colors.indigo }]}>{label ?? 'Student Safe'}</Text>
        </View>
      );
    case 'campus':
      return (
        <View style={[styles.badge, styles.campusBg]}>
          <MapPin size={13} color={t.colors.coral} />
          <Text style={[styles.label, { color: t.colors.charcoal }]}>
            {label ?? 'Campus Walking'}
          </Text>
        </View>
      );
  }
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: t.radius.full,
  },
  label: {
    fontSize: 11,
    fontFamily: t.fonts.medium,
  },
  verifiedBg: {
    backgroundColor: t.colors.successBg,
    borderColor: t.colors.success,
    borderWidth: 1,
  },
  featuredBg: {
    backgroundColor: t.colors.lavender,
    borderColor: t.colors.violet,
    borderWidth: 1,
  },
  safetyBg: {
    backgroundColor: t.colors.surfaceMuted,
    borderColor: t.colors.borderStrong,
    borderWidth: 1,
  },
  campusBg: {
    backgroundColor: '#fff0ed',
    borderColor: t.colors.coral,
    borderWidth: 1,
  },
});
