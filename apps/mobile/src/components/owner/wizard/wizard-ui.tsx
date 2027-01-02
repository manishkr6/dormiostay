import React, { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch as RNSwitch,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
} from 'react-native';
import {
  AlertCircle,
  AlertTriangle,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  Flame,
  Info,
  LampDesk,
  ShieldCheck,
  Shirt,
  Sparkles,
  Utensils,
  Wifi,
  X,
  Zap,
} from 'lucide-react-native';
import { tokens as t } from '../../../theme';

export function WizardCard({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function WizardSectionHeader({
  icon,
  iconBg = '#ede9fe',
  title,
  subtitle,
  right,
}: {
  icon: ReactNode;
  iconBg?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <View style={styles.headerRow}>
      <View style={[styles.iconWell, { backgroundColor: iconBg }]}>{icon}</View>
      <View style={styles.headerText}>
        <Text style={styles.headerTitle}>{title}</Text>
        {subtitle ? <Text style={styles.headerSubtitle}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function WizardBanner({
  tone,
  label,
}: {
  tone: 'info' | 'warning' | 'error' | 'success';
  label: string;
}) {
  const palette = BANNER_PALETTE[tone];
  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
        ? AlertTriangle
        : tone === 'error'
          ? AlertCircle
          : Info;
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      style={[styles.banner, { backgroundColor: palette.bg, borderColor: palette.border }]}
    >
      <Icon size={16} color={palette.fg} accessible={false} style={styles.bannerIcon} />
      <Text style={[styles.bannerText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

const BANNER_PALETTE = {
  info: { bg: '#eff6ff', border: '#bfdbfe', fg: '#1e40af' },
  warning: { bg: '#fffbeb', border: '#fde68a', fg: '#92400e' },
  error: { bg: '#fff1f2', border: '#fecdd3', fg: '#9f1239' },
  success: { bg: '#f0fdf4', border: '#bbf7d0', fg: '#166534' },
} as const;

export function WizardInput({
  label,
  value,
  onChangeText,
  placeholder,
  icon,
  keyboardType,
  autoCorrect = true,
  editable = true,
  maxLength,
  error,
  helper,
  compact = false,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  icon?: ReactNode;
  keyboardType?: KeyboardTypeOptions;
  autoCorrect?: boolean;
  editable?: boolean;
  maxLength?: number;
  error?: string | undefined;
  helper?: string | undefined;
  compact?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View
        style={[
          styles.inputBox,
          compact && styles.inputBoxCompact,
          focused && styles.inputBoxFocused,
          Boolean(error) && styles.inputBoxError,
          !editable && styles.inputBoxDisabled,
        ]}
      >
        {icon ? <View style={styles.inputIcon}>{icon}</View> : null}
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="#94a3b8"
          keyboardType={keyboardType}
          autoCorrect={autoCorrect}
          editable={editable}
          maxLength={maxLength}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.textInput, compact && styles.textInputCompact]}
        />
      </View>
      {error ? (
        <Text style={styles.fieldError}>{error}</Text>
      ) : helper ? (
        <Text style={styles.fieldHelper}>{helper}</Text>
      ) : null}
    </View>
  );
}

export function WizardTextarea({
  label,
  value,
  onChangeText,
  placeholder,
  editable = true,
  maxLength,
  error,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  editable?: boolean;
  maxLength?: number;
  error?: string | undefined;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View
        style={[
          styles.textareaBox,
          focused && styles.inputBoxFocused,
          Boolean(error) && styles.inputBoxError,
          !editable && styles.inputBoxDisabled,
        ]}
      >
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="#94a3b8"
          editable={editable}
          multiline
          maxLength={maxLength}
          textAlignVertical="top"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={styles.textareaInput}
        />
      </View>
      <View style={styles.textareaFooter}>
        <Text style={styles.fieldError}>{error ?? ''}</Text>
        {maxLength ? (
          <Text style={styles.charCount}>
            {value.length} / {maxLength.toLocaleString('en-IN')}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function WizardSelect({
  label,
  value,
  options,
  onChange,
  icon,
  disabled = false,
  error,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  icon?: ReactNode;
  disabled?: boolean;
  error?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value || 'Select option'}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[
          styles.inputBox,
          Boolean(error) && styles.inputBoxError,
          disabled && styles.inputBoxDisabled,
        ]}
      >
        {icon ? <View style={styles.inputIcon}>{icon}</View> : null}
        <Text style={[styles.selectValue, !value && styles.selectPlaceholder]} numberOfLines={1}>
          {value || 'Select an option'}
        </Text>
        <View style={styles.chevronPill}>
          <ChevronDown size={16} color={t.colors.violet} accessible={false} />
        </View>
      </Pressable>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.modalSheet} onPress={() => undefined}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{label}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close picker"
                onPress={() => setOpen(false)}
                style={styles.modalClose}
              >
                <X size={18} color={t.colors.navy} accessible={false} />
              </Pressable>
            </View>
            <ScrollView style={styles.modalList} showsVerticalScrollIndicator={false}>
              {options.map((option) => {
                const selected = option === value;
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      onChange(option);
                      setOpen(false);
                    }}
                    style={[styles.modalOption, selected && styles.modalOptionSelected]}
                  >
                    <Text
                      style={[styles.modalOptionText, selected && styles.modalOptionTextSelected]}
                    >
                      {option}
                    </Text>
                    {selected ? (
                      <Check
                        size={17}
                        color={t.colors.violet}
                        strokeWidth={2.8}
                        accessible={false}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export function WizardSwitchRow({
  label,
  subtitle,
  icon,
  iconBg = '#ede9fe',
  value,
  disabled = false,
  onChange,
}: {
  label: string;
  subtitle?: string;
  icon?: ReactNode;
  iconBg?: string;
  value: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={[
        styles.switchRow,
        value && styles.switchRowActive,
        disabled && styles.inputBoxDisabled,
      ]}
    >
      {icon ? (
        <View style={[styles.switchIconWell, { backgroundColor: iconBg }]}>{icon}</View>
      ) : null}
      <View style={styles.switchTextCol}>
        <Text style={styles.switchTitle}>{label}</Text>
        {subtitle ? <Text style={styles.switchSubtitle}>{subtitle}</Text> : null}
      </View>
      <RNSwitch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: '#cbd5e1', true: t.colors.violet }}
        thumbColor="#ffffff"
        ios_backgroundColor="#cbd5e1"
      />
    </Pressable>
  );
}

export interface OptionChipItem<V extends string> {
  value: V;
  label: string;
  icon?: ReactNode;
  iconBg?: string;
}

export function pairItems<T>(items: ReadonlyArray<T>): ReadonlyArray<readonly [T, T | null]> {
  const rows: [T, T | null][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push([items[i]!, items[i + 1] ?? null]);
  }
  return rows;
}

export function WizardOptionChips<V extends string>({
  label,
  value,
  options,
  columns,
  disabled = false,
  error,
  onChange,
}: {
  label: string;
  value: V;
  options: ReadonlyArray<OptionChipItem<V>>;
  columns?: 2;
  disabled?: boolean;
  error?: string | undefined;
  onChange: (next: V) => void;
}) {
  const renderChip = (opt: OptionChipItem<V>, gridMode: boolean) => {
    const selected = opt.value === value;
    return (
      <Pressable
        key={opt.value}
        accessibilityRole="radio"
        accessibilityLabel={`${label}: ${opt.label}`}
        accessibilityState={{ selected, disabled }}
        disabled={disabled}
        onPress={() => onChange(opt.value)}
        style={[
          styles.optionChip,
          gridMode && styles.optionChipGrid,
          selected && styles.optionChipSelected,
          disabled && styles.optionChipDisabled,
        ]}
      >
        {opt.icon ? (
          <View style={[styles.chipIconWell, { backgroundColor: opt.iconBg ?? '#ede9fe' }]}>
            {opt.icon}
          </View>
        ) : null}
        <Text
          style={[
            styles.optionChipText,
            gridMode && styles.optionChipTextGrid,
            selected && styles.optionChipTextSelected,
          ]}
          numberOfLines={1}
        >
          {opt.label}
        </Text>
        {gridMode ? (
          <View style={[styles.checkRing, selected && styles.checkRingActive]}>
            {selected ? (
              <Check size={11} color="#ffffff" strokeWidth={3} accessible={false} />
            ) : null}
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {columns === 2 ? (
        <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.gridRows}>
          {pairItems(options).map(([left, right]) => (
            <View key={left.value} style={styles.gridRow}>
              {renderChip(left, true)}
              {right ? renderChip(right, true) : <View style={styles.gridSpacer} />}
            </View>
          ))}
        </View>
      ) : (
        <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.chipWrap}>
          {options.map((opt) => renderChip(opt, false))}
        </View>
      )}
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

export function WizardActionButton({
  label,
  accessibilityLabel,
  variant = 'primary',
  icon,
  iconPosition = 'left',
  loading = false,
  disabled = false,
  fullWidth = false,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  variant?: 'primary' | 'secondary' | 'tint' | 'danger' | 'ghost';
  icon?: (color: string) => ReactNode;
  iconPosition?: 'left' | 'right';
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  onPress: () => void;
}) {
  const isDisabled = disabled || loading;
  const fg =
    variant === 'primary'
      ? '#ffffff'
      : variant === 'tint'
        ? t.colors.violet
        : variant === 'danger'
          ? '#be123c'
          : t.colors.navy;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={[
        styles.btn,
        variant === 'primary' && styles.btnPrimary,
        variant === 'secondary' && styles.btnSecondary,
        variant === 'tint' && styles.btnTint,
        variant === 'danger' && styles.btnDanger,
        variant === 'ghost' && styles.btnGhost,
        fullWidth && styles.btnFullWidth,
        isDisabled && styles.btnDisabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon && iconPosition === 'left' ? (
        icon(fg)
      ) : null}
      <Text style={[styles.btnText, { color: fg }]}>{label}</Text>
      {!loading && icon && iconPosition === 'right' ? icon(fg) : null}
    </Pressable>
  );
}

export function getAmenityVisual(name: string): {
  bg: string;
  fg: string;
  renderIcon: (color: string, size?: number) => ReactNode;
} {
  const key = name.toLowerCase();
  if (key.includes('wi-fi') || key.includes('wifi') || key.includes('internet')) {
    return {
      bg: '#eff6ff',
      fg: '#2563eb',
      renderIcon: (c, s = 18) => <Wifi size={s} color={c} accessible={false} />,
    };
  }
  if (key.includes('cctv') || key.includes('security')) {
    return {
      bg: '#ede9fe',
      fg: '#6d4aff',
      renderIcon: (c, s = 18) => <ShieldCheck size={s} color={c} accessible={false} />,
    };
  }
  if (key.includes('geyser') || key.includes('hot water')) {
    return {
      bg: '#fff7ed',
      fg: '#ea580c',
      renderIcon: (c, s = 18) => <Flame size={s} color={c} accessible={false} />,
    };
  }
  if (key.includes('laundry') || key.includes('washing')) {
    return {
      bg: '#ecfeff',
      fg: '#0891b2',
      renderIcon: (c, s = 18) => <Shirt size={s} color={c} accessible={false} />,
    };
  }
  if (key.includes('meal') || key.includes('food') || key.includes('mess')) {
    return {
      bg: '#fef2f2',
      fg: '#dc2626',
      renderIcon: (c, s = 18) => <Utensils size={s} color={c} accessible={false} />,
    };
  }
  if (key.includes('park')) {
    return {
      bg: '#f0fdf4',
      fg: '#059669',
      renderIcon: (c, s = 18) => <Car size={s} color={c} accessible={false} />,
    };
  }
  if (key.includes('power') || key.includes('backup') || key.includes('inverter')) {
    return {
      bg: '#fefce8',
      fg: '#ca8a04',
      renderIcon: (c, s = 18) => <Zap size={s} color={c} accessible={false} />,
    };
  }
  if (key.includes('desk') || key.includes('study')) {
    return {
      bg: '#f5f3ff',
      fg: '#7c3aed',
      renderIcon: (c, s = 18) => <LampDesk size={s} color={c} accessible={false} />,
    };
  }
  return {
    bg: '#f1f5f9',
    fg: '#475569',
    renderIcon: (c, s = 18) => <Sparkles size={s} color={c} accessible={false} />,
  };
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    padding: 15,
    gap: 14,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  iconWell: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15.5,
    lineHeight: 20,
    color: t.colors.navy,
  },
  headerSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.slate,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  bannerIcon: {
    marginTop: 1,
  },
  bannerText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.navy,
  },
  fieldHelper: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    color: t.colors.slate,
  },
  fieldError: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: '#be123c',
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#e4e1f0',
    backgroundColor: '#f8f7fc',
    paddingHorizontal: 12,
    gap: 9,
  },
  inputBoxCompact: {
    minHeight: 44,
    paddingHorizontal: 10,
    gap: 7,
  },
  inputBoxFocused: {
    borderColor: t.colors.violet,
    backgroundColor: '#ffffff',
  },
  inputBoxError: {
    borderColor: '#e11d48',
    backgroundColor: '#fff1f2',
  },
  inputBoxDisabled: {
    opacity: 0.55,
  },
  inputIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 14.5,
    color: t.colors.navy,
    paddingVertical: 10,
  },
  textInputCompact: {
    fontSize: 14,
    paddingVertical: 8,
  },
  textareaBox: {
    minHeight: 104,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#e4e1f0',
    backgroundColor: '#f8f7fc',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  textareaInput: {
    flex: 1,
    minHeight: 84,
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.navy,
    padding: 0,
  },
  textareaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  charCount: {
    fontFamily: t.fonts.medium,
    fontSize: 11.5,
    color: t.colors.slate,
  },
  selectValue: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.navy,
  },
  selectPlaceholder: {
    fontFamily: t.fonts.body,
    color: '#94a3b8',
  },
  chevronPill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#ede9fe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '62%',
    paddingBottom: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e8e6f2',
  },
  modalTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    color: t.colors.navy,
  },
  modalClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalList: {
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 12,
  },
  modalOptionSelected: {
    backgroundColor: '#f5f3ff',
  },
  modalOptionText: {
    fontFamily: t.fonts.body,
    fontSize: 15,
    color: t.colors.navy,
  },
  modalOptionTextSelected: {
    fontFamily: t.fonts.bold,
    color: t.colors.violet,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f8f7fc',
    borderWidth: 1.5,
    borderColor: '#e4e1f0',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  switchRowActive: {
    borderColor: '#c4b5fd',
    backgroundColor: '#f5f3ff',
  },
  switchIconWell: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchTextCol: {
    flex: 1,
    gap: 1,
  },
  switchTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    color: t.colors.navy,
  },
  switchSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.slate,
  },
  gridRows: {
    gap: 9,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 9,
  },
  gridSpacer: {
    flex: 1,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 8,
    paddingRight: 12,
    paddingVertical: 8,
    minHeight: 42,
    borderRadius: 13,
    backgroundColor: '#f8f7fc',
    borderWidth: 1.5,
    borderColor: '#e4e1f0',
  },
  optionChipGrid: {
    flex: 1,
    minHeight: 52,
    paddingLeft: 9,
    paddingRight: 10,
  },
  optionChipSelected: {
    backgroundColor: '#f5f3ff',
    borderColor: t.colors.violet,
  },
  optionChipDisabled: {
    opacity: 0.5,
  },
  chipIconWell: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionChipText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.navy,
    flexShrink: 1,
  },
  optionChipTextGrid: {
    flex: 1,
  },
  optionChipTextSelected: {
    color: t.colors.indigo,
  },
  checkRing: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkRingActive: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.violet,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 44,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 999,
  },
  btnPrimary: {
    backgroundColor: t.colors.violet,
    shadowColor: t.colors.violet,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 3,
  },
  btnSecondary: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#dcd9eb',
  },
  btnTint: {
    backgroundColor: '#ede9fe',
    borderWidth: 1,
    borderColor: '#ddd6fe',
  },
  btnDanger: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
  },
  btnGhost: {
    backgroundColor: '#f1f0f7',
    paddingHorizontal: 14,
  },
  btnFullWidth: {
    width: '100%',
    minHeight: 50,
    borderRadius: 999,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  btnText: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
  },
});
