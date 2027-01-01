import React, { useRef, useState } from 'react';
import {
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
import {
  AlertTriangle,
  Calendar,
  CalendarCheck,
  CalendarClock,
  CalendarX2,
  Info,
  X,
} from 'lucide-react-native';
import {
  formatVisitTime,
  isVisitDue,
  visitActions,
  visitActionNeedsDueTime,
  type Visit,
  type VisitAction,
  type VisitRole,
} from '../../../../visits';
import { checkVisitTime, defaultIstDateAndTime, visitTextError } from '../../lib/visit-form';
import type { VisitActionPayload } from '../../lib/visits-api';
import type { NativeVisitsSession, Snapshot } from '../../lib/visits-session';
import { useRevealFocusedField } from '../../hooks/use-reveal-focused-field';
import { tokens as t } from '../../theme';
import { StyledPressable } from '../styled-pressable';
import { Button } from '../ui';
import { IstDateTimePicker } from './IstDateTimePicker';
import { InlineNotice } from './VisitStatusBadge';

export interface VisitActionDialogProps {
  visible: boolean;
  visit: Visit | null;
  action: VisitAction | null;
  role: VisitRole;
  /** Hide during foreground auth revalidation while keeping draft in session. */
  revalidating?: boolean | undefined;
  session: NativeVisitsSession | null;
  snapshot: Snapshot;
  now: number;
  onClose: () => void;
  onSubmit: (visit: Visit, action: VisitAction, payload: VisitActionPayload) => Promise<void>;
  onCheckStatus: (visitId: string) => Promise<void>;
}

const DIALOG_TITLES: Record<VisitAction, string> = {
  accept: 'Accept visit request',
  reject: 'Reject visit request',
  'propose-new-time': 'Suggest another time',
  cancel: 'Cancel visit',
  'mark-no-show': 'Mark as no-show',
  'confirm-new-time': 'Confirm new time',
  'tenant-confirm-completed': 'Confirm you visited',
};

const SUBMIT_LABELS: Record<VisitAction, string> = {
  accept: 'Accept visit',
  reject: 'Reject visit',
  'propose-new-time': 'Send new time',
  cancel: 'Cancel visit',
  'mark-no-show': 'Mark no-show',
  'confirm-new-time': 'Confirm new time',
  'tenant-confirm-completed': 'Confirm visited',
};

const TENANT_CANCEL_CHIPS = [
  'Change of plans',
  'Schedule conflict',
  'Found another stay',
  'Timing didn’t work',
] as const;

function actionVisual(action: VisitAction): { icon: React.ReactNode; bg: string } {
  if (action === 'cancel' || action === 'reject') {
    return {
      icon: <CalendarX2 size={20} color={t.colors.error} accessible={false} />,
      bg: t.colors.errorBg,
    };
  }
  if (action === 'propose-new-time') {
    return {
      icon: <CalendarClock size={20} color={t.colors.violetPressed} accessible={false} />,
      bg: t.colors.lavender,
    };
  }
  if (action === 'mark-no-show') {
    return {
      icon: <AlertTriangle size={20} color={t.colors.warningText} accessible={false} />,
      bg: t.colors.warningBg,
    };
  }
  return {
    icon: <CalendarCheck size={20} color={t.colors.successText} accessible={false} />,
    bg: t.colors.verifiedBg,
  };
}

export function VisitActionDialog({
  visible,
  visit,
  action,
  role,
  revalidating = false,
  session,
  snapshot,
  now,
  onClose,
  onSubmit,
  onCheckStatus,
}: VisitActionDialogProps) {
  const [localError, setLocalError] = useState<string | null>(null);
  const [noteFocused, setNoteFocused] = useState(false);
  // The iOS sheet starts below the top of the screen, but KeyboardAvoidingView measures inside the
  // sheet. Without this gap it lifts the footer too little and the keyboard covers it.
  const { height: windowHeight } = useWindowDimensions();
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  const sheetTop =
    Platform.OS === 'ios' && sheetHeight !== null ? Math.max(0, windowHeight - sheetHeight) : 0;
  const scroll = useRef<ScrollView>(null);
  const { scrollProps, contentProps } = useRevealFocusedField(scroll);

  const targetKey = `${visit?.id ?? ''}:${action ?? ''}`;
  const [prevTargetKey, setPrevTargetKey] = useState(targetKey);
  if (prevTargetKey !== targetKey) {
    setPrevTargetKey(targetKey);
    setLocalError(null);
  }

  if (!visible || revalidating || !visit || !action || !session) {
    return null;
  }

  const actionLegal =
    visitActions(role, visit.status).includes(action) &&
    (!visitActionNeedsDueTime(role, action) || isVisitDue(visit, now));
  if (!actionLegal) {
    return null;
  }

  const draft = session.getDraft(visit.id);
  const defaults = defaultIstDateAndTime(now);
  const date = draft.date || defaults.date;
  const time = draft.time || defaults.time;
  const note = draft.note;

  const write = snapshot.writes[visit.id];
  const isBusy = write !== undefined && write.problem === null;
  const isLocked = write?.problem?.locked === true;
  const isChecking = snapshot.checking === visit.id;

  const needsNewTime = action === 'propose-new-time';
  const showsNoteField =
    action === 'reject' ||
    action === 'propose-new-time' ||
    action === 'cancel' ||
    action === 'mark-no-show';

  const noteLabel =
    action === 'reject'
      ? 'Reason for rejecting (optional)'
      : action === 'cancel'
        ? 'Reason for cancelling (optional)'
        : action === 'propose-new-time'
          ? 'Note for the student (optional)'
          : 'Note (optional)';

  const handleConfirm = async () => {
    setLocalError(null);
    if (
      !visitActions(role, visit.status).includes(action) ||
      (visitActionNeedsDueTime(role, action) && !isVisitDue(visit, now))
    ) {
      onClose();
      return;
    }

    if (showsNoteField) {
      const noteErr = visitTextError(note);
      if (noteErr) {
        setLocalError(noteErr);
        return;
      }
    }

    let proposedDatetime: string | undefined;
    if (needsNewTime) {
      const timeCheck = checkVisitTime(date, time, now);
      if (timeCheck.dateError || timeCheck.timeError || timeCheck.instant === null) {
        setLocalError(
          timeCheck.dateError ?? timeCheck.timeError ?? 'Choose a valid date and time in IST.',
        );
        return;
      }
      proposedDatetime = new Date(timeCheck.instant).toISOString();
    }

    const trimmedNote = note.trim();
    const payload: VisitActionPayload = {
      action,
      ...(proposedDatetime ? { proposed_datetime: proposedDatetime } : {}),
      ...(showsNoteField && trimmedNote ? { note: trimmedNote } : {}),
    };

    await onSubmit(visit, action, payload);
  };

  const counterparty =
    role === 'owner'
      ? (visit.tenant_name ?? 'Prospective student')
      : (visit.property_name ?? 'Stay');
  const visual = actionVisual(action);
  const isDestructive = action === 'reject' || action === 'cancel';
  const showCancelChips = action === 'cancel' && role === 'tenant';
  const scheduledText = formatVisitTime(visit.effective_scheduled_datetime, now);

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <SafeAreaView
        testID="sheet-safe-area"
        style={styles.safe}
        edges={['top', 'bottom']}
        onLayout={(event) => setSheetHeight(event.nativeEvent.layout.height)}
      >
        <KeyboardAvoidingView
          testID="sheet-keyboard-avoiding"
          style={styles.flex}
          // Android too: an edge-to-edge window does not shrink for the keyboard.
          behavior="padding"
          keyboardVerticalOffset={sheetTop}
        >
          <View style={styles.headerShell}>
            <View style={styles.grabber} accessible={false} />
            <View style={styles.header}>
              <View style={[styles.headerIconWell, { backgroundColor: visual.bg }]}>
                {visual.icon}
              </View>
              <View style={styles.headerText}>
                <Text accessibilityRole="header" style={styles.headerTitle}>
                  {DIALOG_TITLES[action]}
                </Text>
                <Text style={styles.headerSubtitle}>
                  {isDestructive ? 'Confirm before updating this visit' : 'Review visit details'}
                </Text>
              </View>
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Close dialog"
                onPress={onClose}
                style={styles.closeTarget}
                pressedStyle={styles.pressed}
              >
                <View style={styles.closeCircle}>
                  <X size={19} color={t.colors.navy} accessible={false} />
                </View>
              </StyledPressable>
            </View>
          </View>

          <ScrollView
            {...scrollProps}
            ref={scroll}
            testID="sheet-scroll"
            style={styles.canvas}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View {...contentProps} style={styles.content}>
              {/* Summary card */}
              <View style={styles.summaryCard}>
                <Text style={styles.summaryEyebrow}>{role === 'owner' ? 'STUDENT' : 'STAY'}</Text>
                <Text style={styles.summaryTitle}>{counterparty}</Text>
                <View style={styles.summarySlot}>
                  <Calendar size={15} color={t.colors.violetPressed} accessible={false} />
                  <Text style={styles.summarySlotText}>{scheduledText}</Text>
                </View>
              </View>

              {action === 'cancel' ? (
                <View style={styles.calloutRose}>
                  <Info
                    size={16}
                    color={t.colors.errorText}
                    style={styles.calloutIcon}
                    accessible={false}
                  />
                  <Text style={styles.calloutRoseText}>
                    The other person will see that this visit was cancelled, along with any reason
                    you share.
                  </Text>
                </View>
              ) : null}

              {action === 'confirm-new-time' ? (
                <InlineNotice
                  tone="info"
                  message={`Confirming will lock in ${scheduledText} for this visit.`}
                />
              ) : null}

              {action === 'tenant-confirm-completed' ? (
                <InlineNotice
                  tone="info"
                  message="Confirm this only after you have visited the property in person."
                />
              ) : null}

              {action === 'mark-no-show' ? (
                <InlineNotice
                  tone="warning"
                  message="Mark as no-show only if the scheduled visit time has passed and the student did not attend."
                />
              ) : null}

              {needsNewTime ? (
                <View style={styles.card}>
                  <IstDateTimePicker
                    date={date}
                    time={time}
                    disabled={isBusy || isLocked}
                    onChangeDate={(nextDate) => session.setDraft(visit.id, { date: nextDate })}
                    onChangeTime={(nextTime) => session.setDraft(visit.id, { time: nextTime })}
                  />
                </View>
              ) : null}

              {showsNoteField ? (
                <View style={styles.card}>
                  <Text style={styles.fieldLabel}>{noteLabel}</Text>

                  {showCancelChips ? (
                    <View style={styles.chipRow}>
                      {TENANT_CANCEL_CHIPS.map((chip) => {
                        const selected = note.trim() === chip;
                        return (
                          <StyledPressable
                            key={chip}
                            accessibilityRole="button"
                            accessibilityLabel={`Use reason: ${chip}`}
                            accessibilityState={{ selected, disabled: isBusy || isLocked }}
                            disabled={isBusy || isLocked}
                            onPress={() => {
                              setLocalError(null);
                              session.setDraft(visit.id, { note: selected ? '' : chip });
                            }}
                            style={[styles.chip, selected && styles.chipSelected]}
                            pressedStyle={styles.pressed}
                          >
                            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                              {chip}
                            </Text>
                          </StyledPressable>
                        );
                      })}
                    </View>
                  ) : null}

                  <TextInput
                    accessibilityLabel={noteLabel}
                    value={note}
                    maxLength={500}
                    multiline
                    editable={!isBusy && !isLocked}
                    textAlignVertical="top"
                    placeholder="Add helpful context if needed"
                    placeholderTextColor="#94a3b8"
                    onFocus={() => setNoteFocused(true)}
                    onBlur={() => setNoteFocused(false)}
                    onChangeText={(text) => {
                      setLocalError(null);
                      session.setDraft(visit.id, { note: text });
                    }}
                    style={[
                      styles.textarea,
                      noteFocused &&
                        (isDestructive ? styles.textareaFocusedRed : styles.textareaFocused),
                      localError && !needsNewTime ? styles.textareaError : null,
                      (isBusy || isLocked) && styles.textareaDisabled,
                    ]}
                  />
                  <View style={styles.counterRow}>
                    <Text style={styles.counterText}>Optional</Text>
                    <Text style={styles.counterText}>{`${note.length} / 500`}</Text>
                  </View>
                  {localError && !needsNewTime ? (
                    <InlineNotice tone="error" message={localError} />
                  ) : null}
                </View>
              ) : null}

              {localError && (needsNewTime || !showsNoteField) ? (
                <InlineNotice tone="error" message={localError} />
              ) : null}

              {write?.problem ? (
                <View style={styles.problemBox}>
                  <InlineNotice
                    tone={write.problem.locked ? 'warning' : 'error'}
                    message={write.problem.message}
                  />
                  {write.problem.locked ? (
                    <Button
                      label={isChecking ? 'Checking…' : 'Check status'}
                      variant="secondary"
                      loading={isChecking}
                      disabled={isChecking}
                      onPress={() => void onCheckStatus(visit.id)}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              accessibilityState={{ disabled: isBusy }}
              disabled={isBusy}
              onPress={onClose}
              style={[styles.footerBtn, styles.backPill, isBusy && styles.disabled]}
              pressedStyle={styles.backPillPressed}
            >
              <Text style={styles.backPillText}>Back</Text>
            </StyledPressable>
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel={SUBMIT_LABELS[action]}
              accessibilityState={{ disabled: isBusy || isLocked, busy: isBusy }}
              disabled={isBusy || isLocked}
              onPress={() => void handleConfirm()}
              style={[
                styles.footerBtn,
                styles.submitPill,
                isDestructive ? styles.submitDestructive : styles.submitPrimary,
                (isBusy || isLocked) && styles.disabled,
              ]}
              pressedStyle={
                isDestructive ? styles.submitDestructivePressed : styles.submitPrimaryPressed
              }
            >
              {isBusy ? <ActivityIndicator size="small" color={t.colors.surface} /> : null}
              <Text style={styles.submitPillText}>{SUBMIT_LABELS[action]}</Text>
            </StyledPressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: t.colors.surface,
  },
  flex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.5,
  },
  headerShell: {
    backgroundColor: t.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.cardOutline,
    paddingTop: 8,
  },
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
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
  canvas: {
    flex: 1,
    backgroundColor: '#f6f6fb',
  },
  content: {
    padding: 14,
    gap: 12,
  },
  summaryCard: {
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    padding: 14,
    gap: 6,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  summaryEyebrow: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.7,
    color: t.colors.slate,
  },
  summaryTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16.5,
    lineHeight: 22,
    color: t.colors.navy,
  },
  summarySlot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: t.colors.pastelPurple,
    borderWidth: 1,
    borderColor: '#e2dbfb',
    marginTop: 2,
  },
  summarySlotText: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    lineHeight: 18,
    color: t.colors.navy,
    flexShrink: 1,
  },
  calloutRose: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  calloutIcon: {
    marginTop: 2,
  },
  calloutRoseText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13.5,
    lineHeight: 19,
    color: t.colors.errorText,
  },
  card: {
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    padding: 14,
    gap: 10,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  fieldLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: '#e2e0ed',
    backgroundColor: '#f8f8fc',
  },
  chipSelected: {
    borderColor: '#fca5a5',
    backgroundColor: '#fef2f2',
  },
  chipText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 17,
    color: t.colors.charcoal,
  },
  chipTextSelected: {
    fontFamily: t.fonts.bold,
    color: t.colors.errorText,
  },
  textarea: {
    minHeight: 108,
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
  textareaFocused: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.surface,
  },
  textareaFocusedRed: {
    borderColor: t.colors.error,
    backgroundColor: t.colors.surface,
  },
  textareaError: {
    borderColor: t.colors.error,
  },
  textareaDisabled: {
    opacity: 0.6,
  },
  counterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  counterText: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.slate,
  },
  problemBox: {
    gap: t.spacing.sm,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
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
  backPill: {
    backgroundColor: '#f1f5f9',
  },
  backPillPressed: {
    backgroundColor: '#e2e8f0',
  },
  backPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  submitPill: {},
  submitPrimary: {
    backgroundColor: t.colors.violet,
  },
  submitPrimaryPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  submitDestructive: {
    backgroundColor: t.colors.error,
  },
  submitDestructivePressed: {
    backgroundColor: t.colors.errorText,
  },
  submitPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.surface,
    textAlign: 'center',
  },
});
