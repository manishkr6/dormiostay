import { useState, type ReactNode } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import {
  Building2,
  Calendar,
  CalendarCheck,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Info,
  ListChecks,
  MessageSquare,
  Phone,
  Reply,
} from 'lucide-react-native';
import {
  formatVisitTime,
  isActiveVisitStatus,
  isVisitDue,
  VISIT_SHARING_LABELS,
  VISIT_STATUS_LABELS,
  visitActions,
  visitActionNeedsDueTime,
  type VisitAction,
  type VisitEvent,
  type VisitStatus,
} from '../../../../visits';
import { visibleOwnerPhone } from '../../lib/visits-session';
import { tokens as t } from '../../theme';
import { StyledPressable } from '../styled-pressable';
import { tenantCard } from '../tenant-ui';
import { Button } from '../ui';
import type { VisitCardProps } from './VisitCard';
import { InlineNotice, VisitStatusBadge } from './VisitStatusBadge';

export const VISIT_ACTION_LABELS: Record<VisitAction, string> = {
  accept: 'Accept',
  reject: 'Reject',
  'propose-new-time': 'Suggest another time',
  cancel: 'Cancel visit',
  'mark-no-show': 'Mark no-show',
  'confirm-new-time': 'Confirm new time',
  'tenant-confirm-completed': 'I visited',
};

interface Accent {
  dot: string;
  halo: string;
  text: string;
}
const AMBER: Accent = { dot: t.colors.amber, halo: t.colors.warningBg, text: t.colors.warningText };
const EMERALD: Accent = {
  dot: t.colors.success,
  halo: t.colors.successBg,
  text: t.colors.successText,
};
const VIOLET: Accent = {
  dot: t.colors.violet,
  halo: t.colors.lavender,
  text: t.colors.violetPressed,
};
const SLATE: Accent = { dot: '#94a3b8', halo: '#e2e8f0', text: t.colors.slate };

/** Amber waits on the owner, violet on the student, emerald is agreed, slate is over. */
const ACCENTS: Record<VisitStatus, Accent> = {
  pending: AMBER,
  reschedule_requested: VIOLET,
  accepted: EMERALD,
  confirmed: EMERALD,
  completed: SLATE,
  rejected: SLATE,
  cancelled: SLATE,
  no_show: SLATE,
};

/** Closed steps stay distinguishable in the log, where the card's own slate would hide them. */
const LOG_DOTS: Record<VisitStatus, string> = {
  pending: AMBER.dot,
  reschedule_requested: VIOLET.dot,
  accepted: EMERALD.dot,
  confirmed: EMERALD.dot,
  completed: EMERALD.dot,
  rejected: t.colors.error,
  cancelled: t.colors.error,
  no_show: t.colors.error,
};

const ACTORS: Record<VisitEvent['actor_role'], string> = {
  tenant: 'Tenant',
  owner: 'Owner',
  admin: 'Admin',
  system: 'System',
};

function logLabel(event: VisitEvent): string {
  const step = event.to_status === 'pending' ? 'Requested' : VISIT_STATUS_LABELS[event.to_status];
  return `${step} · ${ACTORS[event.actor_role]}`;
}

/** "Sat, 2 Jan 2027, 11:00 am IST" in the pieces the rail and the top row show. */
function dateParts(iso: string, now: number) {
  const text = formatVisitTime(iso, now);
  const [weekday, date, time] = text.split(', ');
  if (!weekday || !date || !time) return null;
  const [day = '', month = ''] = date.split(' ');
  return { weekday: weekday.toUpperCase(), day, month: month.toUpperCase(), time };
}

function Hint({ children }: { children: ReactNode }) {
  return (
    <View style={styles.hint}>
      <Info size={14} color={t.colors.slate} style={styles.lineIcon} accessible={false} />
      <Text style={styles.hintText}>{children}</Text>
    </View>
  );
}

function Note({ tone, label, text }: { tone: 'tenant' | 'owner'; label: string; text: string }) {
  const owner = tone === 'owner';
  const Icon = owner ? Reply : MessageSquare;
  const color = owner ? t.colors.successText : t.colors.violetPressed;
  return (
    <View testID={`visit-note-${tone}`} style={[styles.note, owner ? styles.noteOwner : null]}>
      <View style={styles.noteHeader}>
        <Icon size={13} color={color} accessible={false} />
        <Text style={[styles.noteLabel, { color }]}>{label}</Text>
      </View>
      <Text style={styles.noteText}>{text}</Text>
    </View>
  );
}

function StatusLog({ events, now }: { events: VisitEvent[]; now: number }) {
  return (
    <View testID="visit-status-log" style={styles.log}>
      <Text style={styles.logCaption}>
        Notes are attached when you or the owner update a visit status.
      </Text>
      {events.map((event, index) => (
        <View key={event.id} style={styles.logRow}>
          <View style={styles.logRail}>
            <View style={[styles.logDot, { backgroundColor: LOG_DOTS[event.to_status] }]} />
            {index < events.length - 1 ? <View style={styles.logLine} /> : null}
          </View>
          <View style={styles.logBody}>
            <Text style={styles.logStep}>{logLabel(event)}</Text>
            <Text style={styles.logTime}>{formatVisitTime(event.created_at, now)}</Text>
            {event.note ? (
              <Text style={styles.logNote}>
                <Text style={styles.logNoteLabel}>Note: </Text>
                {event.note}
              </Text>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** One visit of the signed-in student. Owner Visits keeps its own card. */
export function TenantVisitCard({
  visit,
  now,
  write,
  notice,
  checking = false,
  canRequestAgain = false,
  onAction,
  onCheckStatus,
  onOpenProperty,
  onRequestAgain,
  onReview,
  onReport,
  isLast = true,
  stackTimeline = false,
  logOpen: controlledLogOpen,
  onToggleLog,
}: VisitCardProps) {
  const [localLogOpen, setLocalLogOpen] = useState(false);
  const logOpen = controlledLogOpen ?? localLogOpen;
  const toggleLog = () =>
    onToggleLog ? onToggleLog(visit.id) : setLocalLogOpen((current) => !current);

  const isBusy = write !== undefined && write.problem === null;
  const isLocked = write?.problem?.locked === true;
  const status = isBusy ? write.target : visit.status;
  const accent = ACCENTS[status];
  const slug = visit.property_slug;
  const hidden = visit.property_name === null;
  const title = visit.property_name ?? 'Stay not listed right now';
  const reportLabel = `The owner of: ${title}`;

  const slotIso =
    isBusy && write.proposedAt ? write.proposedAt : visit.effective_scheduled_datetime;
  const slotText = formatVisitTime(slotIso, now);
  const originalText = formatVisitTime(visit.requested_datetime, now);
  const parts = dateParts(slotIso, now);
  const due = isVisitDue(visit, now);
  const phone = visibleOwnerPhone(visit, write);

  const actions =
    isLocked || isBusy
      ? []
      : visitActions('tenant', visit.status).filter(
          (action) => due || !visitActionNeedsDueTime('tenant', action),
        );
  const primaryActions = actions.filter((action) => action !== 'cancel');
  const showReview = status === 'completed' && !write && slug !== null && onReview !== undefined;

  const callOwner = () => {
    const number = phone?.replace(/[^\d+]/g, '');
    if (number) void Linking.openURL(`tel:${number}`);
  };

  const identity = (
    <>
      <View testID="visit-icon-well" style={[styles.well, { backgroundColor: accent.halo }]}>
        <Building2 size={20} color={accent.text} accessible={false} />
      </View>
      <View style={styles.identityText}>
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        {visit.room_sharing_type ? (
          <Text style={styles.subtitle}>{VISIT_SHARING_LABELS[visit.room_sharing_type]}</Text>
        ) : null}
      </View>
    </>
  );

  const card = (
    <View testID="tenant-visit-card" style={styles.card}>
      <View style={styles.topRow}>
        <VisitStatusBadge status={status} variant="tenant" />
        {parts ? (
          <View style={styles.time}>
            <Clock size={14} color={t.colors.slate} accessible={false} />
            <Text style={styles.timeText}>
              {stackTimeline
                ? `${parts.weekday} ${parts.day} ${parts.month} · ${parts.time}`
                : parts.time}
            </Text>
          </View>
        ) : null}
      </View>

      {slug !== null && !hidden && onOpenProperty ? (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel={`View ${title}`}
          onPress={() => onOpenProperty(slug)}
          style={styles.identity}
          pressedStyle={styles.pressed}
        >
          {identity}
        </StyledPressable>
      ) : (
        <View style={styles.identity}>{identity}</View>
      )}

      <View testID="visit-slot" style={styles.slot}>
        <Calendar size={16} color={t.colors.violet} accessible={false} />
        <Text style={styles.slotText}>{slotText}</Text>
      </View>
      {visit.proposed_datetime && originalText !== formatVisitTime(visit.proposed_datetime, now) ? (
        <View style={styles.hint}>
          <CalendarClock
            size={14}
            color={t.colors.warningText}
            style={styles.lineIcon}
            accessible={false}
          />
          <Text style={styles.originalText}>Originally requested: {originalText}</Text>
        </View>
      ) : null}

      {visit.message ? <Note tone="tenant" label="Your message" text={visit.message} /> : null}
      {visit.owner_response_note ? (
        <Note tone="owner" label="Owner’s note" text={visit.owner_response_note} />
      ) : null}

      {hidden ? (
        <Hint>
          This stay isn’t listed right now, so its details are hidden. You can still manage your
          visit.
        </Hint>
      ) : null}
      {visit.status === 'pending' && !write ? <Hint>Waiting for the owner to reply.</Hint> : null}
      {(visit.status === 'accepted' || visit.status === 'confirmed') && !due && !write ? (
        <Hint>You can confirm that you visited once the visit time has passed.</Hint>
      ) : null}
      {onReview && actions.includes('tenant-confirm-completed') ? (
        <Hint>Been there? Tap “I visited”, and you can then review this stay.</Hint>
      ) : null}
      {showReview && !visit.tenant_confirmed_completed_at ? (
        <Hint>
          You haven’t confirmed this visit, so you can’t review the stay. Pull down to refresh, or
          contact support if you did visit.
        </Hint>
      ) : null}

      {isBusy ? <InlineNotice tone="info" message="Saving update..." /> : null}
      {write?.problem ? (
        <InlineNotice tone={isLocked ? 'warning' : 'error'} message={write.problem.message} />
      ) : null}
      {isLocked ? (
        <Button
          label={checking ? 'Checking...' : 'Check status'}
          variant="secondary"
          loading={checking}
          disabled={checking}
          onPress={() => onCheckStatus(visit.id)}
        />
      ) : null}
      {notice && !write ? <InlineNotice tone="info" message={notice} /> : null}

      {phone ? (
        <StyledPressable
          accessibilityRole="link"
          accessibilityLabel={`Call owner ${phone}`}
          onPress={callOwner}
          style={styles.primary}
          pressedStyle={styles.primaryPressed}
        >
          <Phone size={16} color={t.colors.surface} accessible={false} />
          <Text style={styles.primaryText}>Call owner: {phone}</Text>
        </StyledPressable>
      ) : null}
      {primaryActions.map((action) => {
        const Icon = action === 'confirm-new-time' ? CalendarCheck : Check;
        return (
          <StyledPressable
            key={action}
            accessibilityRole="button"
            accessibilityLabel={VISIT_ACTION_LABELS[action]}
            onPress={() => onAction(visit, action)}
            style={styles.primary}
            pressedStyle={styles.primaryPressed}
          >
            <Icon size={16} color={t.colors.surface} accessible={false} />
            <Text style={styles.primaryText}>{VISIT_ACTION_LABELS[action]}</Text>
          </StyledPressable>
        );
      })}
      {showReview && visit.tenant_confirmed_completed_at ? (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel={`Review this stay: ${title}`}
          onPress={() => onReview(slug)}
          style={styles.primary}
          pressedStyle={styles.primaryPressed}
        >
          <Text style={styles.primaryText}>Review this stay</Text>
        </StyledPressable>
      ) : null}
      {!isActiveVisitStatus(visit.status) &&
      !hidden &&
      slug !== null &&
      canRequestAgain &&
      onRequestAgain ? (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Request again"
          onPress={() => onRequestAgain(slug)}
          style={styles.secondary}
          pressedStyle={styles.pressed}
        >
          <Text style={styles.secondaryText}>Request again</Text>
        </StyledPressable>
      ) : null}
      {actions.includes('cancel') ? (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel={VISIT_ACTION_LABELS.cancel}
          onPress={() => onAction(visit, 'cancel')}
          style={styles.cancel}
          pressedStyle={styles.cancelPressed}
        >
          <Text style={styles.cancelText}>{VISIT_ACTION_LABELS.cancel}</Text>
        </StyledPressable>
      ) : null}

      {visit.events.length > 0 || onReport ? (
        <View style={styles.utilityRow}>
          {/* The pill looks slim, while the whole 48pt around it can be tapped. */}
          {visit.events.length > 0 ? (
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel={`Status log (${visit.events.length})`}
              accessibilityState={{ expanded: logOpen }}
              onPress={toggleLog}
              style={styles.utilityTarget}
              pressedStyle={styles.pressed}
            >
              <View testID="visit-log-pill" style={[styles.utilityPill, styles.logPill]}>
                <ListChecks size={13} color={t.colors.violetPressed} accessible={false} />
                <Text style={[styles.utilityText, styles.logPillText]}>
                  Status log ({visit.events.length})
                </Text>
                {logOpen ? (
                  <ChevronUp size={13} color={t.colors.violetPressed} accessible={false} />
                ) : (
                  <ChevronDown size={13} color={t.colors.violetPressed} accessible={false} />
                )}
              </View>
            </StyledPressable>
          ) : null}
          {onReport ? (
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel={`Report this user: ${reportLabel}`}
              onPress={() => onReport({ kind: 'user', visitId: visit.id, label: reportLabel })}
              style={[styles.utilityTarget, styles.reportTarget]}
              pressedStyle={styles.pressed}
            >
              <View testID="visit-report-pill" style={[styles.utilityPill, styles.reportPill]}>
                <Flag size={12} color={t.colors.error} accessible={false} />
                <Text style={[styles.utilityText, styles.reportText]}>Report this user</Text>
              </View>
            </StyledPressable>
          ) : null}
        </View>
      ) : null}

      {logOpen && visit.events.length > 0 ? <StatusLog events={visit.events} now={now} /> : null}
    </View>
  );

  if (stackTimeline) return card;

  return (
    <View style={styles.row}>
      {/* The slot in the card says the same, so screen readers skip the rail. */}
      <View
        testID="visit-date-rail"
        style={styles.rail}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {parts ? (
          <>
            <Text style={styles.railLabel}>{parts.weekday}</Text>
            <Text style={[styles.railDay, { color: accent.text }]}>{parts.day}</Text>
            <Text style={styles.railLabel}>{parts.month}</Text>
          </>
        ) : null}
        <View style={[styles.railHalo, { backgroundColor: accent.halo }]}>
          <View testID="visit-rail-dot" style={[styles.railDot, { backgroundColor: accent.dot }]} />
        </View>
        {!isLast ? <View testID="visit-rail-line" style={styles.railLine} /> : null}
      </View>
      <View style={[styles.cardColumn, isLast ? null : styles.cardGap]}>{card}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  rail: { width: 34, alignItems: 'center', paddingTop: 12 },
  railLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.3,
    color: t.colors.slate,
  },
  railDay: { fontFamily: t.fonts.bold, fontSize: 20, lineHeight: 25 },
  railHalo: {
    width: 16,
    height: 16,
    borderRadius: 8,
    marginTop: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railDot: { width: 8, height: 8, borderRadius: 4 },
  railLine: {
    flex: 1,
    width: 2,
    marginTop: 5,
    marginBottom: -6,
    borderRadius: 1,
    backgroundColor: '#dedbea',
  },
  cardColumn: { flex: 1, minWidth: 0 },
  // Inside the row, so the rail's line runs through the gap to the next visit.
  cardGap: { paddingBottom: 14 },
  card: {
    ...tenantCard,
    borderRadius: 18,
    borderColor: '#e5e4ee',
    elevation: 2,
    padding: 14,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  time: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  timeText: {
    flexShrink: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  identity: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: t.colors.surface,
  },
  well: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityText: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontFamily: t.fonts.bold, fontSize: 16, lineHeight: 21, color: t.colors.navy },
  subtitle: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 18, color: t.colors.slate },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2dbfb',
    backgroundColor: t.colors.pastelPurple,
  },
  slotText: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 19,
    color: t.colors.navy,
  },
  hint: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, paddingHorizontal: 2 },
  lineIcon: { marginTop: 2 },
  hintText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  originalText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 12.5,
    lineHeight: 18,
    color: t.colors.warningText,
  },
  note: {
    gap: 3,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e4ee',
    backgroundColor: '#f6f6fb',
  },
  noteOwner: { borderColor: '#c3ead5', backgroundColor: '#effaf4' },
  noteHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  noteLabel: { flexShrink: 1, fontFamily: t.fonts.bold, fontSize: 12.5, lineHeight: 17 },
  noteText: { fontFamily: t.fonts.body, fontSize: 13.5, lineHeight: 19, color: t.colors.charcoal },
  primary: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
  },
  primaryPressed: { backgroundColor: t.colors.violetPressed },
  primaryText: {
    flexShrink: 1,
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 20,
    color: t.colors.surface,
    textAlign: 'center',
  },
  secondary: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: '#d8cef9',
    backgroundColor: t.colors.pastelPurple,
  },
  secondaryText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 19,
    color: t.colors.violetPressed,
  },
  cancel: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },
  cancelPressed: { backgroundColor: t.colors.errorBg },
  cancelText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 19,
    color: t.colors.errorText,
  },
  // Wraps to two lines rather than cutting a label short.
  utilityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 6,
    marginVertical: -4,
  },
  utilityTarget: { minHeight: t.target, justifyContent: 'center' },
  reportTarget: { marginLeft: 'auto' },
  utilityPill: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: t.radius.full,
    borderWidth: 1,
  },
  utilityText: { flexShrink: 1, fontSize: 12, lineHeight: 16 },
  logPill: { borderColor: '#e2dbfb', backgroundColor: t.colors.pastelPurple },
  logPillText: { fontFamily: t.fonts.bold, color: t.colors.violetPressed },
  reportPill: { borderColor: '#fecaca', backgroundColor: t.colors.surface },
  reportText: { fontFamily: t.fonts.bold, color: t.colors.errorText },
  log: { gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#ecebf2' },
  logCaption: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 17, color: t.colors.slate },
  logRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  logRail: { width: 10, alignItems: 'center', paddingTop: 5 },
  logDot: { width: 8, height: 8, borderRadius: 4 },
  logLine: {
    flex: 1,
    width: 2,
    marginTop: 4,
    marginBottom: -11,
    borderRadius: 1,
    backgroundColor: '#e5e4ee',
  },
  logBody: { flex: 1, minWidth: 0, gap: 1 },
  logStep: { fontFamily: t.fonts.bold, fontSize: 13, lineHeight: 18, color: t.colors.navy },
  logTime: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 17, color: t.colors.slate },
  logNote: {
    marginTop: 2,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.charcoal,
  },
  logNoteLabel: { fontFamily: t.fonts.bold, color: t.colors.slate },
});
