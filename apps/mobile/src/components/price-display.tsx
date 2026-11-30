import { Text, View, StyleSheet } from 'react-native';
import { tokens as t } from '../theme';

export interface PriceDisplayProps {
  amount: number;
  period?: string;
  size?: 'small' | 'default' | 'large';
  prefix?: string;
}

export function PriceDisplay({
  amount,
  period = '/ month',
  size = 'default',
  prefix = 'From ',
}: PriceDisplayProps) {
  const formatted = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);

  const displayPeriod = period ? (period.startsWith('/') ? period : `/ ${period}`) : null;

  return (
    <View style={styles.container}>
      {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
      <Text
        style={[
          styles.amount,
          size === 'small' && styles.amountSmall,
          size === 'large' && styles.amountLarge,
        ]}
      >
        {formatted}
      </Text>
      {displayPeriod ? <Text style={styles.period}>{displayPeriod}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
  },
  prefix: {
    fontSize: 12,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
  },
  amount: {
    fontSize: 18,
    fontFamily: t.fonts.bold,
    color: t.colors.indigo,
    fontVariant: ['tabular-nums'],
  },
  amountSmall: {
    fontSize: 15,
  },
  amountLarge: {
    fontSize: 22,
  },
  period: {
    fontSize: 12,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
  },
});
