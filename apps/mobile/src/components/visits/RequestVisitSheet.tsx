import React, { useRef, useState } from 'react';
import {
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
import { CheckCircle2, Mail, X } from 'lucide-react-native';
import {
  formatVisitTime,
  isActiveVisitStatus,
  VISIT_SHARING_LABELS,
  type Visit,
  type VisitSharingType,
} from '../../../../visits';
import { formatAuthError, resendVerificationApi } from '../../lib/auth-api';
import { checkVisitTime, defaultIstDateAndTime, visitTextError } from '../../lib/visit-form';
import {
  useVisitsQueryClient,
  type NativeVisitsSession,
  type Snapshot,
} from '../../lib/visits-session';
import { useAuth } from '../../providers/auth-context';
import { useRevealFocusedField } from '../../hooks/use-reveal-focused-field';
import { tokens as t } from '../../theme';
import { Body, Button, Heading, Textarea } from '../ui';
import { IstDateTimePicker } from './IstDateTimePicker';
import { InlineNotice } from './VisitStatusBadge';

export interface RequestVisitRoomOption {
  id: string;
  sharing_type: VisitSharingType;
  monthly_rent?: number;
  available_beds?: number;
  is_active?: boolean;
}

export interface RequestVisitSheetProps {
  visible: boolean;
  propertyId: string;
  propertyName: string;
  rooms: RequestVisitRoomOption[];
  session: NativeVisitsSession | null;
  snapshot: Snapshot;
  now: number;
  onClose: () => void;
  onViewMyVisits: () => void;
}

export function RequestVisitSheet({
  visible,
  propertyId,
  propertyName,
  rooms,
  session,
  snapshot,
  now,
  onClose,
  onViewMyVisits,
}: RequestVisitSheetProps) {
  const { user, status: authStatus, credentialForUser, refreshSession } = useAuth();
  const queryClient = useVisitsQueryClient();

  // The iOS sheet starts below the top of the screen, but KeyboardAvoidingView measures inside the
  // sheet. Without this gap it lifts the footer too little and the keyboard covers it.
  const { height: windowHeight } = useWindowDimensions();
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  const sheetTop =
    Platform.OS === 'ios' && sheetHeight !== null ? Math.max(0, windowHeight - sheetHeight) : 0;
  const scroll = useRef<ScrollView>(null);
  const { scrollProps, contentProps } = useRevealFocusedField(scroll);
  const messageFocused = useRef(false);
  const showMessage = () => {
    if (messageFocused.current) scroll.current?.scrollToEnd({ animated: true });
  };

  const [localError, setLocalError] = useState<string | null>(null);
  const [createdVisit, setCreatedVisit] = useState<Visit | null>(null);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [refreshingVerification, setRefreshingVerification] = useState(false);

  const resetKey = `${propertyId}:${visible}`;
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    setLocalError(null);
    setCreatedVisit(null);
    setResendMessage(null);
    setResendError(null);
  }

  // Risk 2: hide any open visit sheet during foreground session rechecks while preserving draft.
  if (!visible || authStatus === 'loading' || !user || !session) {
    return null;
  }

  const activeRooms = rooms.filter((room) => room.is_active !== false);
  const draft = session.getRequestDraft(propertyId);
  const defaults = defaultIstDateAndTime(now);
  const date = draft.date || defaults.date;
  const time = draft.time || defaults.time;
  const message = draft.message;
  const selectedRoomId = draft.roomId || null;

  const requestWrite = snapshot.requests[propertyId];
  const requestKey = `request:${propertyId}`;
  const isBusy =
    requestWrite !== undefined && requestWrite.sentId === null && requestWrite.problem === null;
  const isLocked = requestWrite?.problem?.locked === true;
  const isChecking = snapshot.checking === requestKey;

  const existingActiveVisit =
    (Object.values(snapshot.known) as Array<{ visit: Visit }>).find(
      (k) => k.visit.property_id === propertyId && isActiveVisitStatus(k.visit.status),
    )?.visit ?? null;
  const confirmedVisit = createdVisit ?? existingActiveVisit;
  const wasJustSent =
    createdVisit !== null ||
    (confirmedVisit !== null && requestWrite?.sentId === confirmedVisit.id);

  const handleResendVerification = async () => {
    if (resending || !user.email) return;
    setResending(true);
    setResendError(null);
    setResendMessage(null);
    try {
      const res = await resendVerificationApi(user.email);
      setResendMessage(res.message || 'Verification email sent. Check your inbox.');
    } catch (err) {
      setResendError(formatAuthError(err));
    } finally {
      setResending(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (refreshingVerification) return;
    setRefreshingVerification(true);
    setResendError(null);
    try {
      await refreshSession();
    } finally {
      setRefreshingVerification(false);
    }
  };

  const handleSubmit = async () => {
    setLocalError(null);
    const timeCheck = checkVisitTime(date, time, now);
    if (timeCheck.dateError || timeCheck.timeError || timeCheck.instant === null) {
      setLocalError(
        timeCheck.dateError ?? timeCheck.timeError ?? 'Choose a valid date and time in IST.',
      );
      return;
    }
    const textErr = visitTextError(message);
    if (textErr) {
      setLocalError(textErr);
      return;
    }
    const instant = new Date(timeCheck.instant);
    const bearer = () => credentialForUser(user.id);
    if (!bearer()) {
      setLocalError('Your session expired. Sign in again to request a visit.');
      return;
    }

    const trimmedMessage = message.trim();
    const visit = await session.sendRequest(bearer, queryClient, propertyId, {
      property_id: propertyId,
      room_configuration_id: selectedRoomId,
      requested_datetime: instant.toISOString(),
      message: trimmedMessage || null,
    });
    if (visit) {
      setCreatedVisit(visit);
    }
  };

  const handleCheckStatus = async () => {
    await session.checkStatus(() => credentialForUser(user.id), queryClient, {
      kind: 'request',
      propertyId,
    });
  };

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
              <Heading>Request a visit</Heading>
              <Body muted>{propertyName}</Body>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close visit request sheet"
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
            // The keyboard shortens this area; the message is the last field, so show the end.
            onLayout={(event) => {
              scrollProps.onLayout(event);
              showMessage();
            }}
            keyboardShouldPersistTaps="handled"
          >
            <View {...contentProps} style={styles.content}>
              {user.role !== 'tenant' ? (
                <InlineNotice
                  tone="info"
                  message="Only student accounts can request property visits. Switch to a student account to schedule a visit."
                />
              ) : !user.email_verified ? (
                <View style={styles.verifyBox}>
                  <View style={styles.verifyHeader}>
                    <Mail size={22} color={t.colors.violet} accessible={false} />
                    <Text style={styles.verifyTitle}>
                      Verify your email before requesting a visit
                    </Text>
                  </View>
                  <Body muted>
                    Owners only receive visit requests from student accounts with a verified email
                    address. Check your inbox for the verification link sent to {user.email}.
                  </Body>
                  {resendMessage ? <InlineNotice tone="success" message={resendMessage} /> : null}
                  {resendError ? <InlineNotice tone="error" message={resendError} /> : null}
                  <View style={styles.verifyActions}>
                    <Button
                      label={resending ? 'Sending…' : 'Resend verification email'}
                      loading={resending}
                      disabled={resending}
                      onPress={() => void handleResendVerification()}
                    />
                    <Button
                      label={refreshingVerification ? 'Checking…' : 'I’ve verified my email'}
                      variant="secondary"
                      loading={refreshingVerification}
                      disabled={refreshingVerification}
                      onPress={() => void handleRefreshVerification()}
                    />
                  </View>
                </View>
              ) : confirmedVisit ? (
                <View style={styles.confirmedBox}>
                  <View style={styles.verifyHeader}>
                    <CheckCircle2 size={24} color={t.colors.successText} accessible={false} />
                    <Text style={styles.confirmedTitle}>
                      {wasJustSent ? 'Visit request sent' : 'You already have an active visit'}
                    </Text>
                  </View>
                  <Body>
                    Scheduled for{' '}
                    {formatVisitTime(confirmedVisit.effective_scheduled_datetime, now)}.
                  </Body>
                  <Body muted>
                    {wasJustSent
                      ? 'The owner can accept, suggest another time, or reply to your request.'
                      : 'Track or manage this visit from your Visits tab.'}
                  </Body>
                  <View style={styles.verifyActions}>
                    <Button
                      label="View my visits"
                      onPress={() => {
                        onClose();
                        onViewMyVisits();
                      }}
                    />
                    <Button label="Done" variant="secondary" onPress={onClose} />
                  </View>
                </View>
              ) : (
                <>
                  <IstDateTimePicker
                    date={date}
                    time={time}
                    disabled={isBusy || isLocked}
                    onChangeDate={(nextDate) =>
                      session.setRequestDraft(propertyId, { date: nextDate })
                    }
                    onChangeTime={(nextTime) =>
                      session.setRequestDraft(propertyId, { time: nextTime })
                    }
                  />

                  {activeRooms.length > 0 ? (
                    <View style={styles.section}>
                      <Text style={styles.sectionLabel}>Room preference (optional)</Text>
                      <View style={styles.roomChips}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Any room"
                          accessibilityState={{
                            selected: selectedRoomId === null,
                            disabled: isBusy || isLocked,
                          }}
                          disabled={isBusy || isLocked}
                          onPress={() => session.setRequestDraft(propertyId, { roomId: '' })}
                          style={[
                            styles.roomChip,
                            selectedRoomId === null && styles.roomChipSelected,
                          ]}
                        >
                          <Text
                            style={[
                              styles.roomChipText,
                              selectedRoomId === null && styles.roomChipTextSelected,
                            ]}
                          >
                            Any room
                          </Text>
                        </Pressable>
                        {activeRooms.map((room) => {
                          const selected = selectedRoomId === room.id;
                          const label = VISIT_SHARING_LABELS[room.sharing_type];
                          return (
                            <Pressable
                              key={room.id}
                              accessibilityRole="button"
                              accessibilityLabel={label}
                              accessibilityState={{ selected, disabled: isBusy || isLocked }}
                              disabled={isBusy || isLocked}
                              onPress={() =>
                                session.setRequestDraft(propertyId, { roomId: room.id })
                              }
                              style={[styles.roomChip, selected && styles.roomChipSelected]}
                            >
                              <Text
                                style={[
                                  styles.roomChipText,
                                  selected && styles.roomChipTextSelected,
                                ]}
                              >
                                {label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}

                  <Textarea
                    label="Message for the owner (optional)"
                    value={message}
                    maxLength={500}
                    editable={!isBusy && !isLocked}
                    placeholder="Share preferred move-in timing or questions about the room"
                    onChangeText={(text) => session.setRequestDraft(propertyId, { message: text })}
                    onFocus={() => {
                      messageFocused.current = true;
                      showMessage();
                    }}
                    onBlur={() => {
                      messageFocused.current = false;
                    }}
                  />

                  {localError ? <InlineNotice tone="error" message={localError} /> : null}

                  {requestWrite?.problem ? (
                    <View style={styles.problemBox}>
                      <InlineNotice
                        tone={requestWrite.problem.locked ? 'warning' : 'error'}
                        message={requestWrite.problem.message}
                      />
                      {requestWrite.problem.locked ? (
                        <Button
                          label={isChecking ? 'Checking…' : 'Check whether it was sent'}
                          variant="secondary"
                          loading={isChecking}
                          disabled={isChecking}
                          onPress={() => void handleCheckStatus()}
                        />
                      ) : null}
                    </View>
                  ) : null}
                </>
              )}
            </View>
          </ScrollView>

          {user.role === 'tenant' && user.email_verified && !confirmedVisit ? (
            <View style={styles.footer}>
              <View style={styles.footerBtn}>
                <Button label="Cancel" variant="secondary" disabled={isBusy} onPress={onClose} />
              </View>
              <View style={styles.footerBtn}>
                <Button
                  label="Send visit request"
                  loading={isBusy}
                  disabled={isBusy || isLocked}
                  onPress={() => void handleSubmit()}
                />
              </View>
            </View>
          ) : null}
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
  section: {
    gap: t.spacing.sm,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: t.colors.charcoal,
  },
  roomChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing.sm,
  },
  roomChip: {
    minHeight: t.target,
    paddingHorizontal: t.spacing.md,
    justifyContent: 'center',
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: t.colors.borderStrong,
    backgroundColor: t.colors.surface,
  },
  roomChipSelected: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.lavender,
  },
  roomChipText: {
    fontSize: 14,
    fontWeight: '600',
    color: t.colors.charcoal,
  },
  roomChipTextSelected: {
    color: t.colors.indigo,
  },
  verifyBox: {
    padding: t.spacing.lg,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.ivory,
    gap: t.spacing.md,
  },
  verifyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing.sm,
  },
  verifyTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: t.colors.charcoal,
  },
  verifyActions: {
    gap: t.spacing.sm,
    marginTop: t.spacing.sm,
  },
  confirmedBox: {
    padding: t.spacing.lg,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.successBg,
    backgroundColor: t.colors.ivory,
    gap: t.spacing.md,
  },
  confirmedTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: t.colors.charcoal,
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
