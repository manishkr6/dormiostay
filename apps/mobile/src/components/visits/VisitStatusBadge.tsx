import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { VISIT_STATUS_LABELS, type VisitStatus } from '../../../../visits';
import { tokens as t } from '../../theme';
import { StatusPill, type PillTone } from '../tenant-ui';
import { Badge } from '../ui';

export type BadgeTone = 'info' | 'success' | 'warning' | 'error';

const TONES: Record<VisitStatus, BadgeTone> = {
  pending: 'warning',
  accepted: 'success',
  confirmed: 'success',
  completed: 'success',
  reschedule_requested: 'info',
  rejected: 'error',
  cancelled: 'error',
  no_show: 'error',
};

/** Amber waits on the owner, violet on the student, emerald is agreed or done, rose is off. */
const TENANT_TONES: Record<VisitStatus, PillTone> = {
  pending: 'amber',
  reschedule_requested: 'violet',
  accepted: 'emerald',
  confirmed: 'emerald',
  completed: 'emerald',
  rejected: 'rose',
  cancelled: 'rose',
  no_show: 'rose',
};

export function VisitStatusBadge({
  status,
  variant = 'default',
}: {
  status: VisitStatus;
  variant?: 'default' | 'tenant';
}) {
  if (variant === 'tenant') {
    return <StatusPill label={VISIT_STATUS_LABELS[status]} tone={TENANT_TONES[status]} />;
  }
  return <Badge label={VISIT_STATUS_LABELS[status]} tone={TONES[status]} />;
}

const NOTICE_STYLES: Record<BadgeTone, { bg: string; fg: string }> = {
  info: { bg: t.colors.infoBg, fg: t.colors.infoText },
  success: { bg: t.colors.successBg, fg: t.colors.successText },
  warning: { bg: t.colors.warningBg, fg: t.colors.warningText },
  error: { bg: t.colors.errorBg, fg: t.colors.errorText },
};

export function InlineNotice({ tone = 'info', message }: { tone?: BadgeTone; message: string }) {
  const palette = NOTICE_STYLES[tone];
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[noticeStyles.box, { backgroundColor: palette.bg }]}
    >
      <Text style={[noticeStyles.text, { color: palette.fg }]}>{message}</Text>
    </View>
  );
}

const noticeStyles = StyleSheet.create({
  box: {
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.sm,
    borderRadius: t.radius.control,
  },
  text: {
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 20,
  },
});
