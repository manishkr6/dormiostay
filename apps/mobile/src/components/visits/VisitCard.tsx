import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Calendar, ChevronDown, ChevronUp, Home, MessageSquare } from 'lucide-react-native';
import {
  formatVisitTime,
  isVisitDue,
  VISIT_SHARING_LABELS,
  VISIT_STATUS_LABELS,
  visitActions,
  visitActionNeedsDueTime,
  type Visit,
  type VisitAction,
  type VisitRole,
} from '../../../../visits';
import type { VisitWrite } from '../../lib/visits-session';
import { tokens as t } from '../../theme';
import type { ReportTarget } from '../reports/ReportSheet';
import { Badge, Body, Button, Card } from '../ui';
import { TenantVisitCard, VISIT_ACTION_LABELS } from './tenant-visit-card';
import { VisitStatusBadge } from './VisitStatusBadge';
import PLACEHOLDER_LOGO from '../../../assets/dormiostay-logo.png';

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
  /** Tenant only: ends the date rail's line. */
  isLast?: boolean | undefined;
  /** Tenant only: the date moves into the card, for large text. */
  stackTimeline?: boolean | undefined;
  /** Tenant only: with `onToggleLog`, the screen remembers which status logs are open. */
  logOpen?: boolean | undefined;
  onToggleLog?: (visitId: string) => void;
}

/** Students get their own card; the one below is the Owner's. */
export function VisitCard(props: VisitCardProps) {
  return props.role === 'tenant' ? <TenantVisitCard {...props} /> : <OwnerVisitCard {...props} />;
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
}: VisitCardProps) {
  const [historyOpen, setHistoryOpen] = useState(false);

  const isBusy = write !== undefined && write.problem === null;
  const displayedStatus = isBusy ? write.target : visit.status;
  const title = visit.tenant_name ?? 'Prospective student';
  const subtitle = visit.property_name ?? 'Listing';

  const effectiveIso =
    isBusy && write.proposedAt ? write.proposedAt : visit.effective_scheduled_datetime;
  const timeText = formatVisitTime(effectiveIso, now);
  const due = isVisitDue(visit, now);
  const isLocked = write?.problem?.locked === true;
  const availableActions = isLocked || isBusy ? [] : visitActions(role, visit.status);

  return (
    <Card>
      <View style={styles.cardBody}>
        <View style={styles.headerRow}>
          <View style={styles.thumb}>
            <Image
              source={PLACEHOLDER_LOGO}
              style={styles.thumbImg}
              resizeMode="contain"
              accessible={false}
            />
          </View>
          <View style={styles.headerText}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>
            {visit.room_sharing_type ? (
              <Text style={styles.meta}>Room: {VISIT_SHARING_LABELS[visit.room_sharing_type]}</Text>
            ) : null}
          </View>
          <VisitStatusBadge status={displayedStatus} />
        </View>

        <View style={styles.timeRow}>
          <Calendar size={15} color={t.colors.indigo} accessible={false} />
          <Text style={styles.timeText}>{timeText}</Text>
        </View>

        {visit.proposed_datetime &&
        !isSameTextTime(visit.requested_datetime, visit.proposed_datetime, now) ? (
          <Body muted>Originally requested: {formatVisitTime(visit.requested_datetime, now)}</Body>
        ) : null}

        {visit.message ? (
          <View style={styles.noteRow}>
            <MessageSquare size={14} color={t.colors.slate} accessible={false} />
            <Text style={styles.noteText}>Student’s message: {visit.message}</Text>
          </View>
        ) : null}

        {visit.owner_response_note ? (
          <View style={styles.noteRow}>
            <Home size={14} color={t.colors.indigo} accessible={false} />
            <Text style={styles.noteText}>Owner’s note: {visit.owner_response_note}</Text>
          </View>
        ) : null}

        {visit.status === 'pending' && due && !write ? (
          <Badge label="The requested time has already passed." tone="warning" />
        ) : null}

        {isBusy ? <Badge label="Saving update..." tone="info" /> : null}

        {write?.problem ? (
          <View style={styles.problemBox}>
            <Badge
              label={write.problem.message}
              tone={write.problem.locked ? 'warning' : 'error'}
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

        {notice && !write ? <Badge label={notice} tone="info" /> : null}

        {availableActions.length > 0 ? (
          <View style={styles.actionsWrap}>
            {availableActions.map((action) => {
              const needsDue = visitActionNeedsDueTime(role, action);
              if (needsDue && !due) return null;
              const isPrimary =
                action === 'accept' ||
                action === 'confirm-new-time' ||
                action === 'tenant-confirm-completed';
              const isGhost = action === 'reject' || action === 'cancel';
              return (
                <Button
                  key={action}
                  label={VISIT_ACTION_LABELS[action]}
                  variant={isPrimary ? 'primary' : isGhost ? 'ghost' : 'secondary'}
                  onPress={() => onAction(visit, action)}
                />
              );
            })}
          </View>
        ) : null}

        {visit.events.length > 0 ? (
          <View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Visit history (${visit.events.length})`}
              accessibilityState={{ expanded: historyOpen }}
              onPress={() => setHistoryOpen((o) => !o)}
              style={styles.historyToggle}
            >
              <Text style={styles.historyToggleText}>Visit history ({visit.events.length})</Text>
              {historyOpen ? (
                <ChevronUp size={16} color={t.colors.indigo} accessible={false} />
              ) : (
                <ChevronDown size={16} color={t.colors.indigo} accessible={false} />
              )}
            </Pressable>
            {historyOpen ? (
              <View style={styles.historyList}>
                {visit.events.map((evt) => (
                  <View key={evt.id} style={styles.historyItem}>
                    <Text style={styles.historyStatus}>
                      {VISIT_STATUS_LABELS[evt.to_status]} · {evt.actor_role}
                    </Text>
                    <Text style={styles.historyTime}>{formatVisitTime(evt.created_at, now)}</Text>
                    {evt.note ? <Text style={styles.historyNote}>“{evt.note}”</Text> : null}
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {onReport ? (
          <Button
            label="Report this user"
            accessibilityLabel={`Report this user: ${title}`}
            variant="ghost"
            onPress={() => onReport({ kind: 'user', visitId: visit.id, label: title })}
          />
        ) : null}
      </View>
    </Card>
  );
}

function isSameTextTime(a: string, b: string, now: number): boolean {
  return formatVisitTime(a, now) === formatVisitTime(b, now);
}

const styles = StyleSheet.create({
  cardBody: { gap: t.spacing.sm },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: t.spacing.sm },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: t.radius.small,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImg: { width: 28, height: 28 },
  headerText: { flex: 1, gap: 2 },
  title: { fontFamily: t.fonts.heading, fontSize: 18, color: t.colors.indigo },
  subtitle: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.charcoal },
  meta: { fontFamily: t.fonts.body, fontSize: 13, color: t.colors.slate },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  timeText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.charcoal },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  noteText: { flex: 1, fontFamily: t.fonts.body, fontSize: 14, color: t.colors.charcoal },
  problemBox: { gap: t.spacing.xs },
  actionsWrap: { gap: t.spacing.xs, marginTop: 2 },
  historyToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: t.target,
    paddingVertical: 4,
  },
  historyToggleText: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.indigo },
  historyList: {
    gap: 8,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: t.colors.border,
    marginTop: 4,
  },
  historyItem: { gap: 2 },
  historyStatus: { fontFamily: t.fonts.bold, fontSize: 13, color: t.colors.charcoal },
  historyTime: { fontFamily: t.fonts.body, fontSize: 12, color: t.colors.slate },
  historyNote: { fontFamily: t.fonts.body, fontSize: 13, color: t.colors.indigo },
});
