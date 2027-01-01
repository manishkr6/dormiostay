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
  BedDouble,
  BedSingle,
  CalendarPlus,
  CheckCircle2,
  LayoutGrid,
  Mail,
  X,
} from 'lucide-react-native';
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
import { StyledPressable } from '../styled-pressable';
import { Button } from '../ui';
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
  const [messageInputFocused, setMessageInputFocused] = useState(false);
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
          <View style={styles.headerShell}>
            <View style={styles.grabber} accessible={false} />
            <View style={styles.header}>
              <View style={styles.headerIconWell}>
                <CalendarPlus size={20} color={t.colors.violetPressed} accessible={false} />
              </View>
              <View style={styles.headerText}>
                <Text accessibilityRole="header" style={styles.headerTitle}>
                  Request a visit
                </Text>
                <Text style={styles.headerSubtitle} numberOfLines={1}>
                  {propertyName}
                </Text>
              </View>
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Close visit request sheet"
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

          <ScrollView
            {...scrollProps}
            ref={scroll}
            testID="sheet-scroll"
            style={styles.canvas}
            // The keyboard shortens this area; the message is the last field, so show the end.
            onLayout={(event) => {
              scrollProps.onLayout(event);
              showMessage();
            }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View {...contentProps} style={styles.content}>
              {user.role !== 'tenant' ? (
                <InlineNotice
                  tone="info"
                  message="Only student accounts can request property visits. Switch to a student account to schedule a visit."
                />
              ) : !user.email_verified ? (
                <View style={styles.stateCard}>
                  <View style={styles.stateIconWell}>
                    <Mail size={22} color={t.colors.violetPressed} accessible={false} />
                  </View>
                  <Text style={styles.stateTitle}>Verify your email before requesting a visit</Text>
                  <Text style={styles.stateBody}>
                    Owners only receive visit requests from student accounts with a verified email
                    address. Check your inbox for the verification link sent to {user.email}.
                  </Text>
                  {resendMessage ? <InlineNotice tone="success" message={resendMessage} /> : null}
                  {resendError ? <InlineNotice tone="error" message={resendError} /> : null}
                  <View style={styles.stateActions}>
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
                <View style={styles.stateCard}>
                  <View style={[styles.stateIconWell, styles.confirmedIconWell]}>
                    <CheckCircle2 size={24} color={t.colors.successText} accessible={false} />
                  </View>
                  <Text style={styles.stateTitle}>
                    {wasJustSent ? 'Visit request sent' : 'You already have an active visit'}
                  </Text>
                  <Text style={styles.stateTime}>
                    Scheduled for{' '}
                    {formatVisitTime(confirmedVisit.effective_scheduled_datetime, now)}.
                  </Text>
                  <Text style={styles.stateBody}>
                    {wasJustSent
                      ? 'The owner can accept, suggest another time, or reply to your request.'
                      : 'Track or manage this visit from your Visits tab.'}
                  </Text>
                  <View style={styles.stateActions}>
                    <StyledPressable
                      accessibilityRole="button"
                      accessibilityLabel="View my visits"
                      onPress={() => {
                        onClose();
                        onViewMyVisits();
                      }}
                      style={styles.submitPill}
                      pressedStyle={styles.submitPillPressed}
                    >
                      <Text style={styles.submitPillText}>View my visits</Text>
                    </StyledPressable>
                    <StyledPressable
                      accessibilityRole="button"
                      accessibilityLabel="Done"
                      onPress={onClose}
                      style={styles.cancelPill}
                      pressedStyle={styles.cancelPillPressed}
                    >
                      <Text style={styles.cancelPillText}>Done</Text>
                    </StyledPressable>
                  </View>
                </View>
              ) : (
                <>
                  <View style={styles.card}>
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
                  </View>

                  {activeRooms.length > 0 ? (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Room preference (optional)</Text>
                      <View style={styles.roomChips}>
                        <StyledPressable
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
                          pressedStyle={styles.pressed}
                        >
                          <LayoutGrid
                            size={14}
                            color={
                              selectedRoomId === null ? t.colors.surface : t.colors.violetPressed
                            }
                            accessible={false}
                          />
                          <Text
                            style={[
                              styles.roomChipText,
                              selectedRoomId === null && styles.roomChipTextSelected,
                            ]}
                          >
                            Any room
                          </Text>
                        </StyledPressable>
                        {activeRooms.map((room) => {
                          const selected = selectedRoomId === room.id;
                          const label = VISIT_SHARING_LABELS[room.sharing_type];
                          const BedIcon = room.sharing_type === 'single' ? BedSingle : BedDouble;
                          return (
                            <StyledPressable
                              key={room.id}
                              accessibilityRole="button"
                              accessibilityLabel={label}
                              accessibilityState={{ selected, disabled: isBusy || isLocked }}
                              disabled={isBusy || isLocked}
                              onPress={() =>
                                session.setRequestDraft(propertyId, { roomId: room.id })
                              }
                              style={[styles.roomChip, selected && styles.roomChipSelected]}
                              pressedStyle={styles.pressed}
                            >
                              <BedIcon
                                size={14}
                                color={selected ? t.colors.surface : t.colors.violetPressed}
                                accessible={false}
                              />
                              <Text
                                style={[
                                  styles.roomChipText,
                                  selected && styles.roomChipTextSelected,
                                ]}
                              >
                                {label}
                              </Text>
                            </StyledPressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>Message for the owner (optional)</Text>
                    <TextInput
                      accessibilityLabel="Message for the owner (optional)"
                      value={message}
                      maxLength={500}
                      multiline
                      editable={!isBusy && !isLocked}
                      textAlignVertical="top"
                      placeholder="Share preferred move-in timing or questions about the room"
                      placeholderTextColor="#94a3b8"
                      onChangeText={(text) =>
                        session.setRequestDraft(propertyId, { message: text })
                      }
                      onFocus={() => {
                        messageFocused.current = true;
                        setMessageInputFocused(true);
                        showMessage();
                      }}
                      onBlur={() => {
                        messageFocused.current = false;
                        setMessageInputFocused(false);
                      }}
                      style={[
                        styles.textarea,
                        messageInputFocused && styles.textareaFocused,
                        (isBusy || isLocked) && styles.disabled,
                      ]}
                    />
                    <View style={styles.counterRow}>
                      <Text style={styles.counterText}>Optional</Text>
                      <Text style={styles.counterText}>{`${message.length} / 500`}</Text>
                    </View>
                  </View>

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
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                accessibilityState={{ disabled: isBusy }}
                disabled={isBusy}
                onPress={onClose}
                style={[styles.footerBtn, styles.cancelPill, isBusy && styles.disabled]}
                pressedStyle={styles.cancelPillPressed}
              >
                <Text style={styles.cancelPillText}>Cancel</Text>
              </StyledPressable>
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Send visit request"
                accessibilityState={{ disabled: isBusy || isLocked, busy: isBusy }}
                disabled={isBusy || isLocked}
                onPress={() => void handleSubmit()}
                style={[
                  styles.footerBtn,
                  styles.submitPill,
                  (isBusy || isLocked) && styles.disabled,
                ]}
                pressedStyle={styles.submitPillPressed}
              >
                {isBusy ? <ActivityIndicator size="small" color={t.colors.surface} /> : null}
                <Text style={styles.submitPillText}>Send visit request</Text>
              </StyledPressable>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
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
    backgroundColor: t.colors.lavender,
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
    gap: 10,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  cardTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  roomChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  roomChip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: '#e2e0ed',
    backgroundColor: '#f8f8fc',
  },
  roomChipSelected: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.violet,
  },
  roomChipText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 17,
    color: t.colors.navy,
  },
  roomChipTextSelected: {
    color: t.colors.surface,
  },
  textarea: {
    minHeight: 104,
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
  stateCard: {
    padding: 20,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
    alignItems: 'center',
    gap: 10,
  },
  stateIconWell: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmedIconWell: {
    backgroundColor: t.colors.verifiedBg,
  },
  stateTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 18,
    lineHeight: 24,
    color: t.colors.navy,
    textAlign: 'center',
  },
  stateTime: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 20,
    color: t.colors.violetPressed,
    textAlign: 'center',
  },
  stateBody: {
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.slate,
    textAlign: 'center',
  },
  stateActions: {
    width: '100%',
    gap: 10,
    marginTop: 4,
  },
  problemBox: { gap: t.spacing.sm },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  footerBtn: { flex: 1 },
  cancelPill: {
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: t.radius.full,
    backgroundColor: '#f1f5f9',
  },
  cancelPillPressed: { backgroundColor: '#e2e8f0' },
  cancelPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  submitPill: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
  },
  submitPillPressed: { backgroundColor: t.colors.violetPressed },
  submitPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.surface,
    textAlign: 'center',
  },
});
