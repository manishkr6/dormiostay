import React, { useState, type ReactNode, type Ref } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';
import { tokens as t } from '../theme';

export interface AuthInputProps extends TextInputProps {
  label: string;
  error?: string | undefined;
  helper?: ReactNode | undefined;
  leftIcon?: ReactNode;
  isPassword?: boolean;
  /** Lets a form move the focus here, for example from the keyboard's Next key. */
  ref?: Ref<TextInput>;
}

export function AuthInput({
  label,
  error,
  helper,
  leftIcon,
  isPassword = false,
  style,
  ref,
  ...props
}: AuthInputProps) {
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputWrap,
          focused && styles.inputFocused,
          Boolean(error) && styles.inputError,
        ]}
      >
        {leftIcon && <View style={styles.leftIcon}>{leftIcon}</View>}
        <TextInput
          {...props}
          ref={ref}
          secureTextEntry={isPassword && !visible}
          placeholderTextColor={t.colors.slate}
          accessibilityLabel={label}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          style={[
            styles.input,
            leftIcon ? styles.inputWithLeftIcon : undefined,
            isPassword ? styles.inputWithToggle : undefined,
            style,
          ]}
        />
        {isPassword && (
          <Pressable
            onPress={() => setVisible((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Hide password' : 'Show password'}
            accessibilityState={{ selected: visible }}
            hitSlop={8}
            style={styles.toggleButton}
          >
            {visible ? (
              <EyeOff size={18} color={t.colors.slate} accessible={false} />
            ) : (
              <Eye size={18} color={t.colors.slate} accessible={false} />
            )}
          </Pressable>
        )}
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.errorText}>
          {error}
        </Text>
      ) : (
        (helper ?? null)
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    marginBottom: 14,
  },
  label: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.charcoal,
    marginBottom: 6,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
    paddingHorizontal: 14,
  },
  inputFocused: {
    borderColor: t.colors.violet,
    borderWidth: 1.5,
  },
  inputError: {
    borderColor: t.colors.error,
  },
  leftIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 15,
    color: t.colors.charcoal,
    paddingVertical: 12,
  },
  inputWithLeftIcon: {
    paddingLeft: 0,
  },
  inputWithToggle: {
    paddingRight: 8,
  },
  toggleButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
  },
  errorText: {
    marginTop: 5,
    fontFamily: t.fonts.medium,
    fontSize: 12,
    color: t.colors.errorText,
  },
});
