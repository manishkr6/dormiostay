import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Star, Trash2, X } from 'lucide-react-native';
import { useRevealFocusedField } from '../../hooks/use-reveal-focused-field';
import type { WritePhase } from '../../hooks/use-property-reviews';
import { tokens as t } from '../../theme';
import { StyledPressable } from '../styled-pressable';
import { InlineNotice } from '../visits/VisitStatusBadge';
import { REVIEW_TEXT_MAX, reviewTextLength } from '../../lib/reviews-api';

/** Call it just before adding something at the end of the form that has to be seen. */
const RevealEnd = createContext<() => void>(() => undefined);

/** The page sheet that the review and reply forms share, with what became of the last write. */
export function SheetFrame({
  title,
  subtitle,
  closeLabel,
  onClose,
  phase,
  failure,
  onCheckAgain,
  submitLabel,
  onSubmit,
  children,
}: {
  title: string;
  subtitle: string;
  closeLabel: string;
  onClose: () => void;
  phase: WritePhase;
  failure: string | null;
  onCheckAgain: () => void;
  submitLabel: string;
  /** Null when the form cannot be sent. */
  onSubmit: (() => void) | null;
  children: ReactNode;
}) {
  // The iOS sheet starts below the top of the screen, but KeyboardAvoidingView measures inside the
  // sheet. Without this gap the keyboard covers the footer (as in RequestVisitSheet).
  const { height: windowHeight, fontScale } = useWindowDimensions();
  // At the largest iOS sizes a fixed title and buttons leave no room for the form above the
  // keyboard, so they scroll with it.
  const hugeText = fontScale > 2;
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  const sheetTop =
    Platform.OS === 'ios' && sheetHeight !== null ? Math.max(0, windowHeight - sheetHeight) : 0;
  const scroll = useRef<ScrollView>(null);
  const { scrollProps, contentProps } = useRevealFocusedField(scroll);
  const endIsGrowing = useRef(false);
  useEffect(() => {
    if (!failure) return;
    scroll.current?.scrollTo({ y: 0, animated: true });
    // Android reads the live region itself; iOS has none.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(failure);
  }, [failure]);

  const busy = phase === 'sending' || phase === 'checking';
  const header = (
    <View style={[styles.headerShell, hugeText && styles.inFormShell]}>
      {hugeText ? null : <View style={styles.grabber} accessible={false} />}
      <View style={[styles.header, hugeText && styles.inForm]}>
        <View style={styles.headerIconWell}>
          <Star size={19} color={t.colors.amber} fill={t.colors.amber} accessible={false} />
        </View>
        <View style={styles.headerText}>
          <Text accessibilityRole="header" style={styles.headerTitle}>
            {title}
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          onPress={onClose}
          style={styles.closeTarget}
          pressedStyle={styles.pressed}
        >
          <View style={styles.closeCircle}>
            <X size={18} color={t.colors.navy} accessible={false} />
          </View>
        </StyledPressable>
      </View>
    </View>
  );
  const footer = (
    <View style={[styles.footer, hugeText && styles.inForm, hugeText && styles.stacked]}>
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={phase === 'editing' && onSubmit ? 'Cancel' : 'Close'}
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={onClose}
        style={[
          styles.footerBtn,
          styles.cancelPill,
          hugeText && styles.footerBtnFull,
          busy && styles.disabled,
        ]}
        pressedStyle={styles.cancelPillPressed}
      >
        <Text style={styles.cancelPillText}>
          {phase === 'editing' && onSubmit ? 'Cancel' : 'Close'}
        </Text>
      </StyledPressable>
      {phase === 'unconfirmed' ? (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Check if it was saved"
          onPress={onCheckAgain}
          style={[styles.footerBtn, styles.submitPill, hugeText && styles.footerBtnFull]}
          pressedStyle={styles.submitPillPressed}
        >
          <Text style={styles.submitPillText}>Check if it was saved</Text>
        </StyledPressable>
      ) : phase !== 'refused' && onSubmit ? (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel={
            phase === 'checking' ? 'Checking…' : phase === 'sending' ? 'Saving…' : submitLabel
          }
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          onPress={onSubmit}
          style={[
            styles.footerBtn,
            styles.submitPill,
            hugeText && styles.footerBtnFull,
            busy && styles.disabled,
          ]}
          pressedStyle={styles.submitPillPressed}
        >
          {busy ? <ActivityIndicator size="small" color={t.colors.surface} /> : null}
          <Text style={styles.submitPillText}>
            {phase === 'checking' ? 'Checking…' : phase === 'sending' ? 'Saving…' : submitLabel}
          </Text>
        </StyledPressable>
      ) : null}
    </View>
  );

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <SafeAreaView
        style={styles.safe}
        edges={['top', 'bottom']}
        onLayout={(event) => setSheetHeight(event.nativeEvent.layout.height)}
      >
        <KeyboardAvoidingView
          style={styles.flex}
          // Android too: an edge-to-edge window does not shrink for the keyboard.
          behavior="padding"
          keyboardVerticalOffset={sheetTop}
        >
          {hugeText ? null : header}

          <ScrollView
            {...scrollProps}
            ref={scroll}
            testID="sheet-scroll"
            onContentSizeChange={() => {
              if (endIsGrowing.current) scroll.current?.scrollToEnd({ animated: true });
              else scrollProps.onContentSizeChange();
              endIsGrowing.current = false;
            }}
            style={styles.canvas}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View {...contentProps} style={styles.content}>
              {hugeText ? header : null}
              {failure ? (
                <InlineNotice tone={phase === 'editing' ? 'error' : 'warning'} message={failure} />
              ) : null}
              <RevealEnd value={() => void (endIsGrowing.current = true)}>
                {phase === 'refused' ? null : children}
              </RevealEnd>
              {hugeText ? footer : null}
            </View>
          </ScrollView>

          {hugeText ? null : footer}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

/** The text of a review or a reply. Its length is counted like the API does. */
export function ReviewTextField({
  label,
  value,
  onChange,
  editable,
  error,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  editable: boolean;
  error: string | null;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.card}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.helperText}>Everyone can read this. Don’t include phone numbers.</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        editable={editable}
        multiline
        textAlignVertical="top"
        placeholder="Share what stood out about the room, food, Wi-Fi, or safety…"
        placeholderTextColor="#94a3b8"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          styles.textInput,
          focused && styles.textInputFocused,
          error ? styles.textInputError : null,
          !editable && styles.disabled,
        ]}
      />
      {error ? <InlineNotice tone="error" message={error} /> : null}
      <Text
        style={styles.small}
      >{`${reviewTextLength(value)} / ${REVIEW_TEXT_MAX} characters`}</Text>
    </View>
  );
}

/** A delete button that asks first, in place. */
export function DeleteAction({
  label,
  question,
  confirmLabel,
  disabled,
  onConfirm,
}: {
  label: string;
  question: string;
  confirmLabel: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const revealEnd = useContext(RevealEnd);
  if (!asking)
    return (
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          revealEnd();
          setAsking(true);
        }}
        style={[styles.deletePill, disabled && styles.disabled]}
        pressedStyle={styles.deletePillPressed}
      >
        <Trash2 size={15} color={t.colors.error} accessible={false} />
        <Text style={styles.deletePillText}>{label}</Text>
      </StyledPressable>
    );
  return (
    <View style={styles.confirmCard}>
      <InlineNotice tone="warning" message={question} />
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={confirmLabel}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          setAsking(false);
          onConfirm();
        }}
        style={[styles.confirmDeleteBtn, disabled && styles.disabled]}
        pressedStyle={styles.confirmDeleteBtnPressed}
      >
        <Text style={styles.submitPillText}>{confirmLabel}</Text>
      </StyledPressable>
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel="Keep it"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setAsking(false)}
        style={[styles.cancelPill, styles.keepBtn, disabled && styles.disabled]}
        pressedStyle={styles.cancelPillPressed}
      >
        <Text style={styles.cancelPillText}>Keep it</Text>
      </StyledPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: t.colors.surface },
  flex: { flex: 1 },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.5 },
  headerShell: {
    backgroundColor: t.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.cardOutline,
    paddingTop: 8,
  },
  inFormShell: { borderBottomWidth: 0, backgroundColor: 'transparent', paddingTop: 0 },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#d8d6e4',
    alignSelf: 'center',
    marginBottom: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  headerIconWell: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: t.colors.warningBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1, minWidth: 0, gap: 1 },
  headerTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 19,
    lineHeight: 24,
    color: t.colors.navy,
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  closeTarget: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  closeCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  canvas: { flex: 1, backgroundColor: '#f6f6fb' },
  content: { padding: 14, gap: 12 },
  card: {
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    padding: 14,
    gap: 8,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  fieldLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 15.5,
    lineHeight: 21,
    color: t.colors.navy,
  },
  helperText: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.slate,
  },
  textInput: {
    minHeight: 112,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#e2e0ed',
    backgroundColor: '#fafafe',
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: t.colors.navy,
  },
  textInputFocused: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.surface,
  },
  textInputError: { borderColor: t.colors.error },
  small: { fontFamily: t.fonts.body, fontSize: 12.5, lineHeight: 17, color: t.colors.slate },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  inForm: {
    paddingHorizontal: 0,
    borderTopWidth: 0,
    borderBottomWidth: 0,
    backgroundColor: 'transparent',
  },
  stacked: { flexDirection: 'column' },
  footerBtn: {
    flex: 1,
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: t.radius.full,
  },
  footerBtnFull: { flex: 0, width: '100%' },
  cancelPill: { backgroundColor: '#f1f5f9' },
  cancelPillPressed: { backgroundColor: '#e2e8f0' },
  cancelPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  submitPill: { backgroundColor: t.colors.violet },
  submitPillPressed: { backgroundColor: t.colors.violetPressed },
  submitPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.surface,
    textAlign: 'center',
  },
  deletePill: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },
  deletePillPressed: { backgroundColor: t.colors.errorBg },
  deletePillText: { fontFamily: t.fonts.bold, fontSize: 14.5, color: t.colors.errorText },
  confirmCard: {
    gap: 10,
    padding: 14,
    borderRadius: 18,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  confirmDeleteBtn: {
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.full,
    backgroundColor: t.colors.error,
  },
  confirmDeleteBtnPressed: { backgroundColor: t.colors.errorText },
  keepBtn: {
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.full,
  },
});
