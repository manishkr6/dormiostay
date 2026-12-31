import { useEffect, useRef, useState } from 'react';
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
  type TextInput,
} from 'react-native';
import { type Href, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { onlineManager } from '@tanstack/react-query';
import { CheckCircle2, X } from 'lucide-react-native';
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
import { Body, Button, Heading, Input } from '../ui';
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
              <Heading>{HEADINGS[target.kind]}</Heading>
              <Body muted>{target.label}</Body>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close report"
              onPress={onClose}
              style={styles.closeButton}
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
              {failure ? <InlineNotice tone="error" message={failure} /> : null}
              {finished ? (
                <View style={styles.section} accessibilityLiveRegion="polite">
                  <CheckCircle2 size={24} color={t.colors.successText} accessible={false} />
                  <Text accessibilityRole="header" style={styles.label}>
                    {phase === 'sent'
                      ? 'Your report was sent'
                      : 'You already have an open report about this'}
                  </Text>
                  <Body>
                    {phase === 'sent'
                      ? 'Our team will review it and let you know in your notifications when it is closed. We don’t tell the other person who reported them.'
                      : 'Our team will review it. You can send a new one after it is closed.'}
                  </Body>
                </View>
              ) : phase === 'denied' ? null : (
                <>
                  <View style={styles.section}>
                    <Text style={styles.label}>What’s wrong?</Text>
                    <View accessibilityRole="radiogroup" accessibilityLabel="What’s wrong?">
                      {REPORT_REASONS[target.kind].map((value) => (
                        <Pressable
                          key={value}
                          accessibilityRole="radio"
                          accessibilityLabel={REPORT_REASON_LABELS[value]}
                          accessibilityState={{ checked: reason === value, disabled: busy }}
                          disabled={busy}
                          onPress={() => {
                            setReason(value);
                            setServerFields((fields) => ({ ...fields, reason: undefined }));
                          }}
                          style={styles.reason}
                        >
                          <View style={[styles.radio, reason === value && styles.radioChecked]}>
                            {reason === value ? <View style={styles.radioDot} /> : null}
                          </View>
                          <Text style={styles.reasonText}>{REPORT_REASON_LABELS[value]}</Text>
                        </Pressable>
                      ))}
                    </View>
                    {reasonError ? <InlineNotice tone="error" message={reasonError} /> : null}
                  </View>

                  <View style={styles.section}>
                    <Input
                      ref={detailsInput}
                      label="What happened?"
                      value={details}
                      editable={!busy}
                      multiline
                      textAlignVertical="top"
                      style={styles.details}
                      onChangeText={(text) => {
                        setDetails(text);
                        setServerFields((fields) => ({ ...fields, details: undefined }));
                      }}
                      helper="Only the DormioStay team reads this. Don’t include passwords or ID numbers."
                      error={detailsError}
                    />
                    <Text style={styles.small}>
                      {length} / {REPORT_DETAILS_MAX} characters (at least {REPORT_DETAILS_MIN}).
                      Spaces at the start and end aren’t counted or sent.
                    </Text>
                  </View>
                  <Body muted>In an emergency, call 112. You can send up to 10 reports a day.</Body>
                </>
              )}
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <View style={styles.footerButton}>
              <Button
                label={finished || phase === 'denied' ? 'Close' : 'Cancel'}
                variant="secondary"
                disabled={busy}
                onPress={onClose}
              />
            </View>
            {phase === 'denied' ? null : (
              <View style={styles.footerButton}>
                {finished ? (
                  <Button
                    label="View my reports"
                    onPress={() => {
                      onClose();
                      router.push(`/${role}/reports` as Href);
                    }}
                  />
                ) : (
                  <Button
                    label={busy ? 'Sending…' : 'Send report'}
                    loading={busy}
                    onPress={() => void submit()}
                  />
                )}
              </View>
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
  closeButton: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.full,
  },
  content: { padding: t.spacing.xl, gap: t.spacing.lg },
  section: { gap: t.spacing.sm },
  label: { fontFamily: t.fonts.bold, fontSize: 16, lineHeight: 24, color: t.colors.indigo },
  small: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: t.colors.slate },
  details: { minHeight: 120 },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing.md,
    minHeight: t.target,
    paddingVertical: t.spacing.sm,
  },
  reasonText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 16,
    lineHeight: 24,
    color: t.colors.charcoal,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: t.radius.full,
    borderWidth: 2,
    borderColor: t.colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioChecked: { borderColor: t.colors.violet },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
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
  footerButton: { flex: 1 },
});
