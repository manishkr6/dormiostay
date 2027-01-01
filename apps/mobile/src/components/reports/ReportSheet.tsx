import { useEffect, useRef, useState } from 'react';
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
import { type Href, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { onlineManager } from '@tanstack/react-query';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Flag,
  MessageSquareWarning,
  ShieldAlert,
  UserRound,
  X,
} from 'lucide-react-native';
import { ApiError } from '../../lib/api-client';
import {
  createReportApi,
  describeSubmitFailure,
  REPORT_DETAILS_MAX,
  REPORT_DETAILS_MIN,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  reportAccessDenial,
  reportDetailsLength,
  REPORTS_OFFLINE,
  REPORTS_SESSION_CHECK,
  type ReporterRole,
  type ReportReason,
} from '../../lib/reports-api';
import { useAuth, useOptionalAuth } from '../../providers/auth-context';
import { useRevealFocusedField } from '../../hooks/use-reveal-focused-field';
import { tokens as t } from '../../theme';
import { StyledPressable } from '../styled-pressable';
import { InlineNotice } from '../visits/VisitStatusBadge';

/** A listing or a review by its id, or the other person in one of the caller's visits. */
export type ReportTarget = { label: string } & (
  | { kind: 'listing'; propertyId: string }
  | { kind: 'user'; visitId: string }
  | { kind: 'review'; reviewId: string }
);

const HEADINGS = {
  listing: 'Report this listing',
  user: 'Report this user',
  review: 'Report this review',
} as const;

function reportedItem(target: ReportTarget) {
  switch (target.kind) {
    case 'listing':
      return { target_type: 'listing', property_id: target.propertyId } as const;
    case 'user':
      return { target_type: 'user', visit_id: target.visitId } as const;
    case 'review':
      return { target_type: 'review', review_id: target.reviewId } as const;
  }
}

type SheetProps = { target: ReportTarget | null; onClose: () => void };

const REASON_ERROR = 'Choose a reason.';
const DETAILS_ERROR = `Describe what happened in ${REPORT_DETAILS_MIN}–${REPORT_DETAILS_MAX.toLocaleString('en-IN')} characters.`;

/** Android reads live regions itself; iOS has none, so the message is announced. */
function announce(message: string) {
  if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
}

/**
 * The report form, bound to the account that opened it. A session recheck of that account only
 * hides it. Any other account, role or session gets neither the form nor its text.
 */
export function ReportSheet({ target, onClose }: SheetProps) {
  // Optional, like the screens that hold this sheet.
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const role: ReporterRole | null =
    user?.role === 'tenant' || user?.role === 'owner' ? user.role : null;
  const scope = user && role ? `${user.id}:${role}:${auth?.sessionGeneration}` : null;
  const targetKey = target ? JSON.stringify(reportedItem(target)) : null;

  const [opened, setOpened] = useState({ targetKey, scope });
  if (opened.targetKey !== targetKey) setOpened({ targetKey, scope });
  const open = opened.targetKey === targetKey ? opened : { targetKey, scope };
  const abandoned = targetKey !== null && (scope === null || open.scope !== scope);
  useEffect(() => {
    if (abandoned) onClose();
  }, [abandoned, onClose]);

  if (!target || !user || !role || abandoned) return null;
  return (
    <ReportForm
      key={`${targetKey}:${scope}`}
      target={target}
      onClose={onClose}
      userId={user.id}
      role={role}
      ready={auth?.status === 'authenticated'}
    />
  );
}

type ServerFields = { reason?: string | undefined; details?: string | undefined };
type Phase = 'editing' | 'sending' | 'sent' | 'already-open' | 'denied';

function ReportForm({
  target,
  onClose,
  userId,
  role,
  ready,
}: {
  target: ReportTarget;
  onClose: () => void;
  userId: string;
  role: ReporterRole;
  ready: boolean;
}) {
  const router = useRouter();
  const { credentialForUser } = useAuth();
  const [phase, setPhase] = useState<Phase>('editing');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [detailsFocused, setDetailsFocused] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<ServerFields>({});
  const detailsInput = useRef<TextInput>(null);
  // The iOS sheet starts below the top of the screen, but KeyboardAvoidingView measures inside the
  // sheet. Without this gap it lifts the footer too little and the keyboard covers it.
  const { height: windowHeight } = useWindowDimensions();
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  const sheetTop =
    Platform.OS === 'ios' && sheetHeight !== null ? Math.max(0, windowHeight - sheetHeight) : 0;
  const scroll = useRef<ScrollView>(null);
  const { scrollProps, contentProps } = useRevealFocusedField(scroll);
  // Set synchronously: a second tap can arrive before the disabled button is drawn.
  const sending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const length = reportDetailsLength(details);
  const detailsInvalid = length < REPORT_DETAILS_MIN || length > REPORT_DETAILS_MAX;
  const reasonError = showErrors && !reason ? REASON_ERROR : serverFields.reason;
  const detailsError =
    (showErrors || length > REPORT_DETAILS_MAX) && detailsInvalid
      ? DETAILS_ERROR
      : serverFields.details;
  const busy = phase === 'sending';

  const fail = (message: string) => {
    setPhase('editing');
    setFailure(message);
    announce(message);
  };

  const submit = async () => {
    if (sending.current) return;
    setShowErrors(true);
    setFailure(null);
    if (!reason || detailsInvalid) {
      announce(!reason ? REASON_ERROR : DETAILS_ERROR);
      if (reason) detailsInput.current?.focus();
      return;
    }
    if (!onlineManager.isOnline()) return fail(`${REPORTS_OFFLINE} Nothing has been sent.`);
    let bearer: string;
    try {
      bearer = credentialForUser(userId);
    } catch {
      return fail(`${REPORTS_SESSION_CHECK} Nothing has been sent.`);
    }

    sending.current = true;
    setServerFields({});
    setPhase('sending');
    try {
      await createReportApi(bearer, {
        reason,
        details: details.trim(),
        ...reportedItem(target),
      });
      if (!mounted.current) return;
      setPhase('sent');
      announce('Your report was sent');
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.code === 'REPORT_ALREADY_OPEN') {
        setPhase('already-open');
        announce('You already have an open report about this');
        return;
      }
      fail(describeSubmitFailure(error, target.kind));
      if (reportAccessDenial(error)) {
        setReason(null);
        setDetails('');
        setPhase('denied');
      } else if (error instanceof ApiError && error.status === 422) {
        // The API's own wording is for developers; these name what to correct.
        setServerFields({
          ...(error.fields.reason ? { reason: 'Choose another reason.' } : {}),
          ...(error.fields.details ? { details: DETAILS_ERROR } : {}),
        });
      }
    } finally {
      sending.current = false;
    }
  };

  // Hidden while the session is being rechecked; the text and any request in flight stay.
  if (!ready) return null;

  const finished = phase === 'sent' || phase === 'already-open';
  const TargetIcon =
    target.kind === 'listing'
      ? Building2
      : target.kind === 'review'
        ? MessageSquareWarning
        : UserRound;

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
                <Flag size={20} color={t.colors.error} accessible={false} />
              </View>
              <View style={styles.headerText}>
                <Text accessibilityRole="header" style={styles.headerTitle}>
                  {HEADINGS[target.kind]}
                </Text>
                <Text style={styles.headerSubtitle}>Private & reviewed by the DormioStay team</Text>
              </View>
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Close report"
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
              {/* Target summary card */}
              <View style={styles.targetCard}>
                <View style={styles.targetIconWell}>
                  <TargetIcon size={17} color={t.colors.errorText} accessible={false} />
                </View>
                <View style={styles.targetText}>
                  <Text style={styles.targetEyebrow}>REPORTING</Text>
                  <Text style={styles.targetLabel}>{target.label}</Text>
                </View>
              </View>

              {failure ? <InlineNotice tone="error" message={failure} /> : null}
              {finished ? (
                <View style={styles.finishedCard} accessibilityLiveRegion="polite">
                  <View
                    style={[
                      styles.finishedIconCircle,
                      phase === 'sent' ? styles.finishedIconSent : styles.finishedIconOpen,
                    ]}
                  >
                    {phase === 'sent' ? (
                      <CheckCircle2 size={28} color={t.colors.successText} accessible={false} />
                    ) : (
                      <AlertCircle size={28} color={t.colors.warningText} accessible={false} />
                    )}
                  </View>
                  <Text accessibilityRole="header" style={styles.finishedTitle}>
                    {phase === 'sent'
                      ? 'Your report was sent'
                      : 'You already have an open report about this'}
                  </Text>
                  <Text style={styles.finishedBody}>
                    {phase === 'sent'
                      ? 'Our team will review it and let you know in your notifications when it is closed. We don’t tell the other person who reported them.'
                      : 'Our team will review it. You can send a new one after it is closed.'}
                  </Text>
                </View>
              ) : phase === 'denied' ? null : (
                <>
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>What’s wrong?</Text>
                    <View
                      accessibilityRole="radiogroup"
                      accessibilityLabel="What’s wrong?"
                      style={styles.reasonList}
                    >
                      {REPORT_REASONS[target.kind].map((value, idx) => {
                        const selected = reason === value;
                        return (
                          <StyledPressable
                            key={value}
                            accessibilityRole="radio"
                            accessibilityLabel={REPORT_REASON_LABELS[value]}
                            accessibilityState={{ checked: selected, disabled: busy }}
                            disabled={busy}
                            onPress={() => {
                              setReason(value);
                              setServerFields((fields) => ({ ...fields, reason: undefined }));
                            }}
                            style={[
                              styles.reasonRow,
                              idx > 0 && styles.reasonDivider,
                              selected && styles.reasonRowSelected,
                              busy && styles.disabled,
                            ]}
                            pressedStyle={styles.reasonRowPressed}
                          >
                            <View style={[styles.radio, selected && styles.radioChecked]}>
                              {selected ? <View style={styles.radioDot} /> : null}
                            </View>
                            <Text
                              style={[styles.reasonText, selected && styles.reasonTextSelected]}
                            >
                              {REPORT_REASON_LABELS[value]}
                            </Text>
                          </StyledPressable>
                        );
                      })}
                    </View>
                    {reasonError ? <InlineNotice tone="error" message={reasonError} /> : null}
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>What happened?</Text>
                    <Text style={styles.helperText}>
                      Only the DormioStay team reads this. Don’t include passwords or ID numbers.
                    </Text>
                    <TextInput
                      ref={detailsInput}
                      accessibilityLabel="What happened?"
                      value={details}
                      editable={!busy}
                      multiline
                      textAlignVertical="top"
                      placeholder="Share dates, what was said, or what looked wrong…"
                      placeholderTextColor="#94a3b8"
                      onFocus={() => setDetailsFocused(true)}
                      onBlur={() => setDetailsFocused(false)}
                      onChangeText={(text) => {
                        setDetails(text);
                        setServerFields((fields) => ({ ...fields, details: undefined }));
                      }}
                      style={[
                        styles.detailsInput,
                        detailsFocused && styles.detailsInputFocused,
                        detailsError ? styles.detailsInputError : null,
                        busy && styles.disabled,
                      ]}
                    />
                    {detailsError ? <InlineNotice tone="error" message={detailsError} /> : null}
                    <Text style={styles.counterText}>
                      {`${length} / ${REPORT_DETAILS_MAX} characters (at least ${REPORT_DETAILS_MIN}). Spaces at the start and end aren’t counted or sent.`}
                    </Text>
                  </View>

                  <View style={styles.safetyCallout}>
                    <ShieldAlert
                      size={17}
                      color={t.colors.warningText}
                      style={styles.safetyIcon}
                      accessible={false}
                    />
                    <Text style={styles.safetyText}>
                      In an emergency, call 112. You can send up to 10 reports a day.
                    </Text>
                  </View>
                </>
              )}
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel={finished || phase === 'denied' ? 'Close' : 'Cancel'}
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={onClose}
              style={[styles.footerBtn, styles.cancelPill, busy && styles.disabled]}
              pressedStyle={styles.cancelPillPressed}
            >
              <Text style={styles.cancelPillText}>
                {finished || phase === 'denied' ? 'Close' : 'Cancel'}
              </Text>
            </StyledPressable>
            {phase === 'denied' ? null : finished ? (
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="View my reports"
                onPress={() => {
                  onClose();
                  router.push(`/${role}/reports` as Href);
                }}
                style={[styles.footerBtn, styles.primaryPill]}
                pressedStyle={styles.primaryPillPressed}
              >
                <Text style={styles.submitPillText}>View my reports</Text>
              </StyledPressable>
            ) : (
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel={busy ? 'Sending…' : 'Send report'}
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                onPress={() => void submit()}
                style={[styles.footerBtn, styles.reportSubmitPill, busy && styles.disabled]}
                pressedStyle={styles.reportSubmitPillPressed}
              >
                {busy ? <ActivityIndicator size="small" color={t.colors.surface} /> : null}
                <Text style={styles.submitPillText}>{busy ? 'Sending…' : 'Send report'}</Text>
              </StyledPressable>
            )}
          </View>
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
    backgroundColor: t.colors.errorBg,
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
  targetCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: t.colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#f5d0d0',
    padding: 13,
  },
  targetIconWell: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#fef2f2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetText: { flex: 1, minWidth: 0, gap: 1 },
  targetEyebrow: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.7,
    color: t.colors.errorText,
  },
  targetLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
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
  cardTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15.5,
    lineHeight: 21,
    color: t.colors.navy,
  },
  reasonList: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#eae8f3',
    overflow: 'hidden',
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: t.target,
    paddingHorizontal: 13,
    paddingVertical: 11,
    backgroundColor: t.colors.surface,
  },
  reasonDivider: {
    borderTopWidth: 1,
    borderTopColor: '#f0eef6',
  },
  reasonRowSelected: {
    backgroundColor: '#fef2f2',
  },
  reasonRowPressed: {
    backgroundColor: '#f8f7fc',
  },
  reasonText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: t.colors.charcoal,
  },
  reasonTextSelected: {
    fontFamily: t.fonts.bold,
    color: t.colors.errorText,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioChecked: { borderColor: t.colors.error },
  radioDot: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: t.colors.error,
  },
  helperText: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  detailsInput: {
    minHeight: 124,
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
  detailsInputFocused: {
    borderColor: t.colors.error,
    backgroundColor: t.colors.surface,
  },
  detailsInputError: {
    borderColor: t.colors.error,
  },
  counterText: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: t.colors.slate,
  },
  safetyCallout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: t.colors.warningBg,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  safetyIcon: { marginTop: 1 },
  safetyText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.warningText,
  },
  finishedCard: {
    backgroundColor: t.colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  finishedIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  finishedIconSent: { backgroundColor: t.colors.verifiedBg },
  finishedIconOpen: { backgroundColor: t.colors.warningBg },
  finishedTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 19,
    lineHeight: 25,
    color: t.colors.navy,
    textAlign: 'center',
  },
  finishedBody: {
    fontFamily: t.fonts.body,
    fontSize: 14.5,
    lineHeight: 21,
    color: t.colors.slate,
    textAlign: 'center',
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
  cancelPill: { backgroundColor: '#f1f5f9' },
  cancelPillPressed: { backgroundColor: '#e2e8f0' },
  cancelPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  reportSubmitPill: { backgroundColor: t.colors.error },
  reportSubmitPillPressed: { backgroundColor: t.colors.errorText },
  primaryPill: { backgroundColor: t.colors.violet },
  primaryPillPressed: { backgroundColor: t.colors.violetPressed },
  submitPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.surface,
    textAlign: 'center',
  },
});
