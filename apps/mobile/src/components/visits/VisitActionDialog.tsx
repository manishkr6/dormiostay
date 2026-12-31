import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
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
import { Body, Button, Heading, Textarea } from '../ui';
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
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Heading>{DIALOG_TITLES[action]}</Heading>
              <Body muted>
                {counterparty} · {formatVisitTime(visit.effective_scheduled_datetime, now)}
              </Body>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close dialog"
              onPress={onClose}
              style={styles.closeBtn}
            >
              <X size={22} color={t.colors.charcoal} accessible={false} />
            </Pressable>
          </View>

          <ScrollView
            {...scrollProps}
            ref={scroll}
            testID="sheet-scroll"
            style={styles.flex}
            keyboardShouldPersistTaps="handled"
          >
            <View {...contentProps} style={styles.content}>
              {action === 'confirm-new-time' ? (
                <InlineNotice
                  tone="info"
                  message={`Confirming will lock in ${formatVisitTime(visit.effective_scheduled_datetime, now)} for this visit.`}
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
                <IstDateTimePicker
                  date={date}
                  time={time}
                  disabled={isBusy || isLocked}
                  onChangeDate={(nextDate) => session.setDraft(visit.id, { date: nextDate })}
                  onChangeTime={(nextTime) => session.setDraft(visit.id, { time: nextTime })}
                />
              ) : null}

              {showsNoteField ? (
                <Textarea
                  label={noteLabel}
                  value={note}
                  maxLength={500}
                  editable={!isBusy && !isLocked}
                  placeholder="Add helpful context if needed"
                  onChangeText={(text) => session.setDraft(visit.id, { note: text })}
                  error={localError && !needsNewTime ? localError : undefined}
                />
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
            <View style={styles.footerBtn}>
              <Button label="Back" variant="secondary" disabled={isBusy} onPress={onClose} />
            </View>
            <View style={styles.footerBtn}>
              <Button
                label={SUBMIT_LABELS[action]}
                variant={action === 'reject' || action === 'cancel' ? 'destructive' : 'primary'}
                loading={isBusy}
                disabled={isBusy || isLocked}
                onPress={() => void handleConfirm()}
              />
            </View>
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
  headerText: {
    flex: 1,
    gap: t.spacing.xs,
  },
  closeBtn: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.full,
  },
  content: {
    padding: t.spacing.xl,
    gap: t.spacing.lg,
  },
  problemBox: {
    gap: t.spacing.sm,
  },
  footer: {
    flexDirection: 'row',
    gap: t.spacing.md,
    paddingHorizontal: t.spacing.xl,
    paddingVertical: t.spacing.lg,
    borderTopWidth: 1,
    borderTopColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
  footerBtn: {
    flex: 1,
  },
});
