import { useState, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { Check, CircleAlert } from 'lucide-react-native';
import { tokens as t } from '../../../theme';
import { host, tabular, tones, type HostTone } from './theme';

export function HostCard({ children, style, ...rest }: ViewProps) {
  return (
    <View {...rest} style={[styles.card, style]}>
      {children}
    </View>
  );
}

export function Pill({
  tone,
  dot = false,
  children,
}: {
  tone: HostTone;
  dot?: boolean;
  children: ReactNode;
}) {
  const { background, border, text, accent } = tones[tone];
  return (
    <View style={[styles.pill, { backgroundColor: background, borderColor: border }]}>
      {dot ? <View style={[styles.dot, { backgroundColor: accent }]} /> : null}
      <Text style={[styles.pillText, { color: text }]}>{children}</Text>
    </View>
  );
}

/** A short tinted message under a field or above an action. */
export function Notice({
  tone,
  children,
  ref,
  ...rest
}: ViewProps & { tone: HostTone; ref?: Ref<View> | undefined }) {
  const { background, border, text, accent } = tones[tone];
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      {...rest}
      {...(ref ? { ref } : {})}
      style={[styles.notice, { backgroundColor: background, borderColor: border }]}
    >
      <View style={styles.noticeIcon}>
        <CircleAlert size={16} color={accent} accessible={false} />
      </View>
      <Text style={[styles.noticeText, { color: text }]}>{children}</Text>
    </View>
  );
}

/**
 * A Pressable with a pressed look. NativeWind wraps Pressable and silently drops a style given as a
 * function (`style={({ pressed }) => …}`), which leaves no layout or colours at all, so the pressed
 * state is kept here and only plain styles are passed on.
 */
export function HostPressable({
  style,
  pressedStyle,
  onPressIn,
  onPressOut,
  ...rest
}: Omit<PressableProps, 'style'> & {
  style: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      {...rest}
      onPressIn={(event) => {
        setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      style={[style, pressed ? pressedStyle : null]}
    />
  );
}

const BUTTONS = {
  primary: { background: host.violet, pressed: host.violetPressed, border: host.violet },
  secondary: { background: host.card, pressed: host.lavender, border: host.indigo },
  quiet: { background: host.card, pressed: host.lavender, border: host.outline },
  ghost: { background: 'transparent', pressed: host.lavender, border: 'transparent' },
} as const;

export function HostButton({
  label,
  onPress,
  variant = 'secondary',
  compact = false,
  disabled = false,
  loading = false,
  icon,
  iconPosition = 'left',
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: keyof typeof BUTTONS;
  compact?: boolean;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  iconPosition?: 'left' | 'right';
  style?: ViewStyle;
}) {
  const look = BUTTONS[variant];
  const color = variant === 'primary' ? '#FFFFFF' : variant === 'ghost' ? host.muted : host.heading;
  const off = disabled || loading;
  return (
    <HostPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: loading }}
      disabled={off}
      onPress={onPress}
      style={[
        styles.button,
        compact ? styles.buttonCompact : styles.buttonFull,
        {
          backgroundColor: look.background,
          borderColor: look.border,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
      pressedStyle={{ backgroundColor: look.pressed }}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={color}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      ) : iconPosition === 'left' ? (
        icon
      ) : null}
      <Text style={[compact ? styles.buttonTextCompact : styles.buttonText, { color }]}>
        {label}
      </Text>
      {!loading && iconPosition === 'right' ? icon : null}
    </HostPressable>
  );
}

/** One numbered part of the application. The number becomes a check mark once it is complete. */
export function StepCard({
  number,
  title,
  description,
  complete,
  progress,
  headingRef,
  children,
  ...rest
}: ViewProps & {
  number: string;
  title: string;
  description: string;
  complete: boolean;
  progress: string;
  headingRef?: Ref<Text>;
}) {
  return (
    <HostCard {...rest}>
      <View style={styles.stepHead}>
        <View
          accessible
          accessibilityLabel={complete ? `Step ${number} complete` : `Step ${number}`}
          style={[styles.stepBadge, complete ? styles.stepBadgeDone : null]}
        >
          {complete ? (
            <Check size={20} color={tones.success.accent} accessible={false} />
          ) : (
            <Text style={styles.stepNumber}>{number}</Text>
          )}
        </View>
        <View style={styles.stepText}>
          <View style={styles.stepTitleRow}>
            <Text
              {...(headingRef ? { ref: headingRef } : {})}
              accessibilityRole="header"
              style={styles.title}
            >
              {title}
            </Text>
            <Pill tone={complete ? 'success' : 'neutral'}>{progress}</Pill>
          </View>
          <Text style={styles.muted}>{description}</Text>
        </View>
      </View>
      {children}
    </HostCard>
  );
}

/** A labelled text field. A required one says so, but never stops a draft by itself. */
export function HostField({
  label,
  required = false,
  accessory,
  leading,
  trailing,
  error,
  highlighted = false,
  counter,
  editable = true,
  value,
  style,
  accessibilityLabel,
  onFocus,
  onBlur,
  ...props
}: Omit<TextInputProps, 'value'> & {
  label: string;
  value: string;
  required?: boolean;
  /** Shown at the end of the label row. */
  accessory?: ReactNode;
  /** Shown inside the field, at its start (e.g. country code). */
  leading?: ReactNode;
  /** Shown inside the field, at its end. */
  trailing?: ReactNode;
  error?: string | null;
  highlighted?: boolean;
  /** The most characters allowed, shown as a live counter. */
  counter?: number;
}) {
  const [focused, setFocused] = useState(false);
  const hint = [required ? 'Required' : null, error].filter(Boolean).join('. ');
  const borderColor = error ? host.required : focused ? host.violet : host.fieldBorder;
  const backgroundColor = !editable ? host.readOnly : highlighted ? host.lavender : host.card;

  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>
          {label}
          {required ? <Text style={styles.required}> *</Text> : null}
        </Text>
        {accessory}
      </View>
      <View
        style={[
          styles.inputBox,
          props.multiline ? styles.multilineBox : null,
          { backgroundColor, borderColor },
        ]}
      >
        {leading ? <View style={styles.leading}>{leading}</View> : null}
        <TextInput
          {...props}
          {...(counter ? { maxLength: counter } : {})}
          value={value}
          editable={editable}
          accessibilityLabel={accessibilityLabel ?? label}
          {...(hint ? { accessibilityHint: hint } : {})}
          accessibilityState={{ ...props.accessibilityState, disabled: !editable }}
          placeholderTextColor="#9CA3AF"
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.inputInner,
            props.multiline ? styles.multilineInner : null,
            trailing ? styles.withTrailing : null,
            style,
          ]}
        />
        {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
        {counter ? (
          <Text style={styles.counterInside}>{`${value.length} / ${counter}`}</Text>
        ) : null}
      </View>
      {error ? (
        <View style={styles.errorRow} accessibilityLiveRegion="polite">
          <View style={styles.noticeIcon}>
            <CircleAlert size={14} color={host.required} accessible={false} />
          </View>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

export const styles = StyleSheet.create({
  card: {
    backgroundColor: host.card,
    borderWidth: 1,
    borderColor: host.border,
    borderRadius: 20,
    padding: 16,
    gap: 16,
    shadowColor: host.heading,
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  title: {
    fontFamily: t.fonts.heading,
    fontSize: 20,
    lineHeight: 28,
    color: host.heading,
    flexShrink: 1,
  },
  muted: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: host.muted },
  mutedSmall: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 18, color: host.muted },
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    flexShrink: 1,
  },
  pillText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 18,
    flexShrink: 1,
    ...tabular,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noticeIcon: { paddingTop: 2 },
  noticeText: { flex: 1, fontFamily: t.fonts.medium, fontSize: 13, lineHeight: 20 },
  button: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
  },
  buttonFull: { minHeight: 48, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 11 },
  buttonCompact: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  buttonText: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 24,
    flexShrink: 1,
    textAlign: 'center',
  },
  buttonTextCompact: { fontFamily: t.fonts.bold, fontSize: 13, lineHeight: 18, flexShrink: 1 },
  stepHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  stepBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: host.lavenderStrong,
    backgroundColor: host.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBadgeDone: {
    borderColor: tones.success.border,
    backgroundColor: tones.success.background,
  },
  stepNumber: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 20,
    color: host.indigo,
    ...tabular,
  },
  stepText: { flex: 1, gap: 4 },
  stepTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  field: { gap: 6 },
  labelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 4,
  },
  label: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 20,
    color: host.heading,
    flexShrink: 1,
  },
  required: { color: host.required },
  inputBox: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  multilineBox: {
    minHeight: 92,
    flexDirection: 'column',
    alignItems: 'stretch',
    paddingBottom: 6,
  },
  leading: {
    paddingLeft: 12,
    justifyContent: 'center',
  },
  inputInner: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 20,
    color: host.text,
  },
  multilineInner: {
    minHeight: 68,
    textAlignVertical: 'top',
  },
  withTrailing: { paddingRight: 44 },
  trailing: { position: 'absolute', right: 2, top: 2 },
  counterInside: {
    alignSelf: 'flex-end',
    paddingHorizontal: 12,
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: host.muted,
    ...tabular,
  },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  errorText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: host.required,
  },
});
