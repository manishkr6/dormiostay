import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { useRevealFocusedField } from '../../hooks/use-reveal-focused-field';
import type { WritePhase } from '../../hooks/use-property-reviews';
import { tokens as t } from '../../theme';
import { Body, Button, Heading, Input } from '../ui';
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
    <View style={[styles.header, hugeText && styles.inForm]}>
      <View style={styles.headerText}>
        <Heading>{title}</Heading>
        <Body muted>{subtitle}</Body>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        onPress={onClose}
        style={styles.close}
      >
        <X size={22} color={t.colors.charcoal} accessible={false} />
      </Pressable>
    </View>
  );
  const footer = (
    <View style={[styles.footer, hugeText && styles.inForm, hugeText && styles.stacked]}>
      <View style={hugeText ? undefined : styles.footerButton}>
        <Button
          label={phase === 'editing' && onSubmit ? 'Cancel' : 'Close'}
          variant="secondary"
          disabled={busy}
          onPress={onClose}
        />
      </View>
      {phase === 'unconfirmed' ? (
        <View style={hugeText ? undefined : styles.footerButton}>
          <Button label="Check if it was saved" onPress={onCheckAgain} />
        </View>
      ) : phase !== 'refused' && onSubmit ? (
        <View style={hugeText ? undefined : styles.footerButton}>
          <Button
            label={
              phase === 'checking' ? 'Checking…' : phase === 'sending' ? 'Saving…' : submitLabel
            }
            loading={busy}
            disabled={busy}
            onPress={onSubmit}
          />
        </View>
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
            style={styles.flex}
            keyboardShouldPersistTaps="handled"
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
  return (
    <View style={styles.field}>
      <Input
        label={label}
        value={value}
        onChangeText={onChange}
        editable={editable}
        multiline
        textAlignVertical="top"
        style={styles.text}
        helper="Everyone can read this. Don’t include phone numbers."
        error={error ?? undefined}
      />
      <Text style={styles.small}>
        {reviewTextLength(value)} / {REVIEW_TEXT_MAX} characters
      </Text>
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
      <Button
        label={label}
        variant="ghost"
        disabled={disabled}
        onPress={() => {
          revealEnd();
          setAsking(true);
        }}
      />
    );
  return (
    <View style={styles.confirm}>
      <InlineNotice tone="warning" message={question} />
      <Button
        label={confirmLabel}
        variant="destructive"
        disabled={disabled}
        onPress={() => {
          setAsking(false);
          onConfirm();
        }}
      />
      <Button
        label="Keep it"
        variant="secondary"
        disabled={disabled}
        onPress={() => setAsking(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: t.colors.surface },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: t.spacing.md,
    paddingHorizontal: t.spacing.xl,
    paddingTop: t.spacing.lg,
    paddingBottom: t.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border,
  },
  headerText: { flex: 1, gap: t.spacing.xs },
  close: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.full,
  },
  content: { padding: t.spacing.xl, gap: t.spacing.lg },
  footer: {
    flexDirection: 'row',
    gap: t.spacing.md,
    paddingHorizontal: t.spacing.xl,
    paddingVertical: t.spacing.lg,
    borderTopWidth: 1,
    borderTopColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
  inForm: { paddingHorizontal: 0, borderTopWidth: 0, borderBottomWidth: 0 },
  stacked: { flexDirection: 'column' },
  footerButton: { flex: 1 },
  field: { gap: t.spacing.sm },
  text: { minHeight: 120 },
  small: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: t.colors.slate },
  confirm: { gap: t.spacing.sm },
});
