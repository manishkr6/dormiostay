import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Building2,
  Calendar,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Info,
  ListChecks,
  MessageSquare,
  Reply,
  X,
} from 'lucide-react-native';
import {
  formatVisitTime,
  isVisitDue,
  VISIT_SHARING_LABELS,
  VISIT_STATUS_LABELS,
  visitActions,
  visitActionNeedsDueTime,
  type Visit,
  type VisitAction,
  type VisitEvent,
  type VisitRole,
  type VisitStatus,
} from '../../../../visits';
import type { VisitWrite } from '../../lib/visits-session';
import { tokens as t } from '../../theme';
import type { ReportTarget } from '../reports/ReportSheet';
import { StyledPressable } from '../styled-pressable';
import { Button } from '../ui';
import { TenantVisitCard, VISIT_ACTION_LABELS } from './tenant-visit-card';
import { InlineNotice, VisitStatusBadge } from './VisitStatusBadge';

export interface VisitCardProps {
  visit: Visit;
  role: VisitRole;
  now: number;
  write?: VisitWrite | undefined;
  notice?: string | undefined;
  checking?: boolean | undefined;
  /** True when the tenant has no other active visit for this property. */
  canRequestAgain?: boolean | undefined;
  onAction: (visit: Visit, action: VisitAction) => void;
  onCheckStatus: (visitId: string) => void;
  onRequestAgain?: (slug: string) => void;
  /** Opens the reviews of the visited listing (T-39). */
  onReview?: (slug: string) => void;
  /** Reports the other person in this visit, whatever its status (T-32M D4). */
  onReport?: (target: ReportTarget) => void;
  /** Opens the visited listing. */
  onOpenProperty?: (slug: string) => void;
  /** Ends the date rail's line. */
  isLast?: boolean | undefined;
  /** Moves the date into the card, for large text. */
  stackTimeline?: boolean | undefined;
  /** Tenant only: with `onToggleLog`, the screen remembers which status logs are open. */
  logOpen?: boolean | undefined;
  onToggleLog?: (visitId: string) => void;
}

/** Students get their own card; the one below is the Owner's. */
export function VisitCard(props: VisitCardProps) {
  return props.role === 'tenant' ? <TenantVisitCard {...props} /> : <OwnerVisitCard {...props} />;
}

interface Accent {
  dot: string;
  halo: string;
  text: string;
}
const AMBER: Accent = { dot: '#d97706', halo: '#fef3c7', text: '#b45309' };
const EMERALD: Accent = { dot: '#059669', halo: '#dcfce7', text: '#047857' };
const VIOLET: Accent = { dot: t.colors.violet, halo: '#ede9fe', text: '#5b21b6' };
const SLATE: Accent = { dot: '#94a3b8', halo: '#e2e8f0', text: '#475569' };

const OWNER_ACCENTS: Record<VisitStatus, Accent> = {
  pending: AMBER,
  reschedule_requested: VIOLET,
  accepted: EMERALD,
  confirmed: EMERALD,
  completed: SLATE,
  rejected: SLATE,
  cancelled: SLATE,
  no_show: SLATE,
};

const LOG_DOTS: Record<VisitStatus, string> = {
  pending: '#d97706',
  reschedule_requested: t.colors.violet,
  accepted: '#059669',
  confirmed: '#059669',
  completed: '#059669',
  rejected: '#e11d48',
  cancelled: '#e11d48',
  no_show: '#e11d48',
};

const ACTORS: Record<VisitEvent['actor_role'], string> = {
  tenant: 'Tenant',
  owner: 'Owner',
  admin: 'Admin',
  system: 'System',
};

function dateParts(iso: string, now: number) {
  const text = formatVisitTime(iso, now);
  const [weekday, date, time] = text.split(', ');
  if (!weekday || !date || !time) return null;
  const [day = '', month = ''] = date.split(' ');
  return { weekday: weekday.toUpperCase(), day, month: month.toUpperCase(), time };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function OwnerVisitCard({
  visit,
  role,
  now,
  write,
  notice,
  checking = false,
  onAction,
  onCheckStatus,
  onReport,
  isLast = true,
  stackTimeline = false,
}: VisitCardProps) {
  const [historyOpen, setHistoryOpen] = useState(false);

  const isBusy = write !== undefined && write.problem === null;
  const isLocked = write?.problem?.locked === true;
  const displayedStatus = isBusy ? write.target : visit.status;
  const accent = OWNER_ACCENTS[displayedStatus];
  const title = visit.tenant_name ?? 'Prospective student';
  const subtitle = visit.property_name ?? 'Listing';
  const initials = getInitials(title);

  const effectiveIso =
    isBusy && write.proposedAt ? write.proposedAt : visit.effective_scheduled_datetime;
  const timeText = formatVisitTime(effectiveIso, now);
  const originalText = formatVisitTime(visit.requested_datetime, now);
  const parts = dateParts(effectiveIso, now);
  const due = isVisitDue(visit, now);
  const availableActions =
    isLocked || isBusy
      ? []
      : visitActions(role, visit.status).filter(
          (action) => !visitActionNeedsDueTime(role, action) || due,
        );
  const primaryActions = availableActions.filter(
    (action) => action === 'accept' || action === 'confirm-new-time',
  );
  const secondaryActions = availableActions.filter(
    (action) =>
      action !== 'accept' &&
      action !== 'confirm-new-time' &&
      action !== 'reject' &&
      action !== 'cancel',
  );
  const negativeActions = availableActions.filter(
    (action) => action === 'reject' || action === 'cancel',
  );

  const card = (
    <View style={styles.card}>
      {/* Top row: status pill + time */}
      <View style={styles.topRow}>
        <VisitStatusBadge status={displayedStatus} />
        {parts ? (
          <View style={styles.clockRow}>
            <Clock size={13} color={t.colors.slate} accessible={false} />
            <Text style={styles.clockText}>
              {stackTimeline
                ? `${parts.weekday} ${parts.day} ${parts.month} · ${parts.time}`
                : parts.time}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Student + Property identity */}
      <View style={styles.identityRow}>
        <View style={[styles.avatar, { backgroundColor: accent.halo }]}>
          <Text style={[styles.avatarText, { color: accent.text }]}>{initials}</Text>
        </View>
        <View style={styles.identityText}>
          <Text style={styles.studentName} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.propertyRow}>
            <Building2 size={12} color={t.colors.slate} accessible={false} />
            <Text style={styles.propertyName} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
          {visit.room_sharing_type ? (
            <View style={styles.roomPill}>
              <Text style={styles.roomPillText}>
                Room: {VISIT_SHARING_LABELS[visit.room_sharing_type]}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Scheduled date strip */}
      <View style={styles.slotStrip}>
        <Calendar size={15} color={t.colors.violet} accessible={false} />
        <Text style={styles.slotText}>{timeText}</Text>
      </View>

      {visit.proposed_datetime &&
      !isSameTextTime(visit.requested_datetime, visit.proposed_datetime, now) ? (
        <View style={styles.origRow}>
          <CalendarClock size={13} color="#b45309" accessible={false} />
          <Text style={styles.origText}>Originally requested: {originalText}</Text>
        </View>
      ) : null}

      {/* Student message & Owner note bubbles */}
      {visit.message ? (
        <View style={styles.studentNote}>
          <View style={styles.noteHead}>
            <MessageSquare size={12} color="#5b21b6" accessible={false} />
            <Text style={[styles.noteHeadText, { color: '#5b21b6' }]}>Student’s message</Text>
          </View>
          <Text style={styles.noteBody}>{visit.message}</Text>
        </View>
      ) : null}

      {visit.owner_response_note ? (
        <View style={styles.ownerNote}>
          <View style={styles.noteHead}>
            <Reply size={12} color="#047857" accessible={false} />
            <Text style={[styles.noteHeadText, { color: '#047857' }]}>Owner’s note</Text>
          </View>
          <Text style={styles.noteBody}>{visit.owner_response_note}</Text>
        </View>
      ) : null}

      {visit.status === 'pending' && due && !write ? (
        <View style={styles.hintRow}>
          <Info size={14} color="#b45309" accessible={false} />
          <Text style={styles.hintWarnText}>The requested time has already passed.</Text>
        </View>
      ) : null}

      {isBusy ? <InlineNotice tone="info" message="Saving update..." /> : null}

      {write?.problem ? (
        <View style={styles.problemBox}>
          <InlineNotice
            tone={write.problem.locked ? 'warning' : 'error'}
            message={write.problem.message}
          />
          {isLocked ? (
            <Button
              label={checking ? 'Checking...' : 'Check status'}
              variant="secondary"
              loading={checking}
              disabled={checking}
              onPress={() => onCheckStatus(visit.id)}
            />
          ) : null}
        </View>
      ) : null}

      {notice && !write ? <InlineNotice tone="info" message={notice} /> : null}

      {/* Compact modern action buttons */}
      {availableActions.length > 0 ? (
        <View style={styles.actionsBlock}>
          {primaryActions.map((action) => (
            <StyledPressable
              key={action}
              accessibilityRole="button"
              accessibilityLabel={VISIT_ACTION_LABELS[action]}
              onPress={() => onAction(visit, action)}
              style={styles.primaryBtn}
              pressedStyle={styles.primaryBtnPressed}
            >
              <Check size={16} color="#ffffff" strokeWidth={2.6} accessible={false} />
              <Text style={styles.primaryBtnText}>{VISIT_ACTION_LABELS[action]}</Text>
            </StyledPressable>
          ))}

          {secondaryActions.length > 0 || negativeActions.length > 0 ? (
            <View style={styles.secondaryRow}>
              {secondaryActions.map((action) => (
                <StyledPressable
                  key={action}
                  accessibilityRole="button"
                  accessibilityLabel={VISIT_ACTION_LABELS[action]}
                  onPress={() => onAction(visit, action)}
                  style={styles.secondaryBtn}
                  pressedStyle={styles.secondaryBtnPressed}
                >
                  <CalendarClock size={14} color={t.colors.violet} accessible={false} />
                  <Text style={styles.secondaryBtnText}>{VISIT_ACTION_LABELS[action]}</Text>
                </StyledPressable>
              ))}
              {negativeActions.map((action) => (
                <StyledPressable
                  key={action}
                  accessibilityRole="button"
                  accessibilityLabel={VISIT_ACTION_LABELS[action]}
                  onPress={() => onAction(visit, action)}
                  style={styles.negativeBtn}
                  pressedStyle={styles.negativeBtnPressed}
                >
                  <X size={14} color="#be123c" accessible={false} />
                  <Text style={styles.negativeBtnText}>{VISIT_ACTION_LABELS[action]}</Text>
                </StyledPressable>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Utility row: Visit history (N) + red Report this user pill */}
      {visit.events.length > 0 || onReport ? (
        <View style={styles.utilityRow}>
          {visit.events.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Visit history (${visit.events.length})`}
              accessibilityState={{ expanded: historyOpen }}
              onPress={() => setHistoryOpen((o) => !o)}
              style={styles.utilityTarget}
            >
              <View style={styles.historyPill}>
                <ListChecks size={13} color="#5b21b6" accessible={false} />
                <Text style={styles.historyPillText}>Visit history ({visit.events.length})</Text>
                {historyOpen ? (
                  <ChevronUp size={13} color="#5b21b6" accessible={false} />
                ) : (
                  <ChevronDown size={13} color="#5b21b6" accessible={false} />
                )}
              </View>
            </Pressable>
          ) : null}

          {onReport ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Report this user: ${title}`}
              onPress={() => onReport({ kind: 'user', visitId: visit.id, label: title })}
              style={[styles.utilityTarget, styles.reportTarget]}
            >
              <View style={styles.reportPill}>
                <Flag size={12} color="#e11d48" accessible={false} />
                <Text style={styles.reportText}>Report this user</Text>
              </View>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Timeline history log */}
      {historyOpen && visit.events.length > 0 ? (
        <View style={styles.historyLog}>
          {visit.events.map((evt, index) => (
            <View key={evt.id} style={styles.logRow}>
              <View style={styles.logRail}>
                <View style={[styles.logDot, { backgroundColor: LOG_DOTS[evt.to_status] }]} />
                {index < visit.events.length - 1 ? <View style={styles.logLine} /> : null}
              </View>
              <View style={styles.logBody}>
                <Text style={styles.logStatus}>
                  {VISIT_STATUS_LABELS[evt.to_status]} · {ACTORS[evt.actor_role]}
                </Text>
                <Text style={styles.logTime}>{formatVisitTime(evt.created_at, now)}</Text>
                {evt.note ? <Text style={styles.logNote}>“{evt.note}”</Text> : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );

  if (stackTimeline) return card;

  return (
    <View style={styles.row}>
      <View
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
        <View style={[styles.railDot, { backgroundColor: accent.dot }]} />
        <View style={[styles.railLine, isLast && styles.railLineEnd]} />
      </View>
      <View style={styles.cardSlot}>{card}</View>
    </View>
  );
}

function isSameTextTime(a: string, b: string, now: number): boolean {
  return formatVisitTime(a, now) === formatVisitTime(b, now);
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  rail: {
    width: 40,
    alignItems: 'center',
    paddingTop: 14,
  },
  railLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 9.5,
    letterSpacing: 0.4,
    color: t.colors.slate,
  },
  railDay: {
    fontFamily: t.fonts.heading,
    fontSize: 20,
    lineHeight: 23,
  },
  railDot: {
    marginTop: 6,
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  railLine: {
    flex: 1,
    width: 2,
    borderRadius: 1,
    backgroundColor: '#d8d4eb',
    marginTop: 6,
    minHeight: 24,
  },
  railLineEnd: {
    backgroundColor: '#e6e3f3',
    marginBottom: 8,
  },
  cardSlot: {
    flex: 1,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    padding: 13,
    gap: 10,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  clockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  clockText: {
    fontFamily: t.fonts.medium,
    fontSize: 11.5,
    color: t.colors.slate,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
  },
  identityText: {
    flex: 1,
    gap: 2,
  },
  studentName: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.navy,
  },
  propertyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  propertyName: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    color: t.colors.charcoal,
  },
  roomPill: {
    alignSelf: 'flex-start',
    marginTop: 2,
    backgroundColor: '#f1f0f7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  roomPillText: {
    fontFamily: t.fonts.medium,
    fontSize: 11,
    color: t.colors.navy,
  },
  slotStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#f5f3ff',
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  slotText: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.indigo,
  },
  origRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: -4,
  },
  origText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    color: '#b45309',
  },
  studentNote: {
    backgroundColor: '#f8f7fc',
    borderWidth: 1,
    borderColor: '#e8e6f2',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 3,
  },
  ownerNote: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 3,
  },
  noteHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  noteHeadText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
  },
  noteBody: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.navy,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fffbeb',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  hintWarnText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 12,
    color: '#92400e',
  },
  problemBox: { gap: 8 },
  actionsBlock: {
    gap: 8,
    marginTop: 2,
  },
  primaryBtn: {
    minHeight: 44,
    borderRadius: 999,
    backgroundColor: t.colors.violet,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 16,
  },
  primaryBtnPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  primaryBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    color: '#ffffff',
  },
  secondaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    minWidth: 132,
    minHeight: 40,
    borderRadius: 999,
    backgroundColor: '#ede9fe',
    borderWidth: 1,
    borderColor: '#ddd6fe',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  secondaryBtnPressed: {
    backgroundColor: '#ddd6fe',
  },
  secondaryBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.violet,
  },
  negativeBtn: {
    minHeight: 40,
    borderRadius: 999,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 14,
  },
  negativeBtnPressed: {
    backgroundColor: '#ffe4e6',
  },
  negativeBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: '#be123c',
  },
  utilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#eceaf5',
    paddingTop: 4,
  },
  utilityTarget: {
    minHeight: 48,
    justifyContent: 'center',
  },
  reportTarget: {
    marginLeft: 'auto',
  },
  historyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#f5f3ff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  historyPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: '#5b21b6',
  },
  reportPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  reportText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: '#e11d48',
  },
  historyLog: {
    paddingTop: 2,
    gap: 2,
  },
  logRow: {
    flexDirection: 'row',
    gap: 9,
  },
  logRail: {
    width: 12,
    alignItems: 'center',
    paddingTop: 4,
  },
  logDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  logLine: {
    flex: 1,
    width: 2,
    backgroundColor: '#e2e0ee',
    marginTop: 2,
    minHeight: 16,
  },
  logBody: {
    flex: 1,
    paddingBottom: 8,
    gap: 1,
  },
  logStatus: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.navy,
  },
  logTime: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.slate,
  },
  logNote: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: '#5b21b6',
    marginTop: 2,
  },
});
