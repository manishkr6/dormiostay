export type NotificationCategory = 'visits' | 'listings' | 'availability' | 'system';

export type DayBucket = 'TODAY' | 'YESTERDAY' | 'EARLIER THIS WEEK' | 'OLDER';

export interface NotificationVisualMeta {
  category: NotificationCategory;
  badgeLabel: string;
  badgeClass: string;
  iconBgClass: string;
  iconColorClass: string;
  iconKind: 'visit' | 'listing' | 'availability' | 'warning' | 'system';
  ctaLabel: string;
  primaryCta: boolean;
}

const IST_TIMEZONE = 'Asia/Kolkata';

export function getNotificationCategory(type: string): NotificationCategory {
  const key = type.toLowerCase();
  if (key.startsWith('visit_') || key.includes('visit')) return 'visits';
  if (key.includes('availability')) return 'availability';
  if (key.startsWith('listing_') || key.includes('property')) return 'listings';
  return 'system';
}

export function getNotificationMeta(
  type: string,
  role: 'owner' | 'tenant' | 'admin' | undefined,
  isUnread: boolean,
): NotificationVisualMeta {
  const key = type.toLowerCase();
  const isOwner = role === 'owner';

  if (key.startsWith('visit_') || key.includes('visit')) {
    const isRequest = key === 'visit_requested';
    const isCancelledOrRejected = key.includes('rejected') || key.includes('cancelled') || key.includes('no_show');
    return {
      category: 'visits',
      badgeLabel: isRequest ? 'Visit Request' : 'Visit Update',
      badgeClass: isCancelledOrRejected
        ? 'bg-[#FEE2E2] text-[#991B1B]'
        : isRequest
          ? 'bg-[#FEF3C7] text-[#92400E]'
          : 'bg-[#EDE9FE] text-[#5B21B6]',
      iconBgClass: isCancelledOrRejected
        ? 'bg-[#FEE2E2]'
        : isRequest
          ? 'bg-[#FEF3C7]'
          : 'bg-[#EDE9FE]',
      iconColorClass: isCancelledOrRejected
        ? 'text-[#B91C1C]'
        : isRequest
          ? 'text-[#B45309]'
          : 'text-[#5B3FF6]',
      iconKind: 'visit',
      ctaLabel: isOwner ? 'View request' : 'View',
      primaryCta: isOwner && isRequest && isUnread,
    };
  }

  if (key.includes('availability')) {
    return {
      category: 'availability',
      badgeLabel: 'Availability',
      badgeClass: 'bg-[#EEF2FF] text-[#3730A3]',
      iconBgClass: 'bg-[#EEF2FF]',
      iconColorClass: 'text-[#4338CA]',
      iconKind: 'availability',
      ctaLabel: isOwner ? 'Update availability' : 'View',
      primaryCta: false,
    };
  }

  if (key.startsWith('listing_') || key.includes('property')) {
    const isWarning = key.includes('changes_requested');
    const isNegative = key.includes('rejected') || key.includes('suspended');
    return {
      category: 'listings',
      badgeLabel: 'Listing Update',
      badgeClass: isNegative
        ? 'bg-[#FEE2E2] text-[#991B1B]'
        : isWarning
          ? 'bg-[#FEF3C7] text-[#92400E]'
          : 'bg-[#DCFCE7] text-[#047857]',
      iconBgClass: isNegative
        ? 'bg-[#FEE2E2]'
        : isWarning
          ? 'bg-[#FEF3C7]'
          : 'bg-[#DCFCE7]',
      iconColorClass: isNegative
        ? 'text-[#B91C1C]'
        : isWarning
          ? 'text-[#B45309]'
          : 'text-[#059669]',
      iconKind: isWarning || isNegative ? 'warning' : 'listing',
      ctaLabel: isOwner ? 'View listing' : 'View',
      primaryCta: false,
    };
  }

  const isHostAlert = key.startsWith('host_');
  const isSuspended = key.includes('suspended') || key.includes('rejected');
  return {
    category: 'system',
    badgeLabel: isHostAlert ? 'Host Update' : 'System',
    badgeClass: isSuspended
      ? 'bg-[#FEE2E2] text-[#991B1B]'
      : key.includes('approved')
        ? 'bg-[#DCFCE7] text-[#047857]'
        : 'bg-[#F1F5F9] text-[#475569]',
    iconBgClass: isSuspended
      ? 'bg-[#FEE2E2]'
      : key.includes('approved')
        ? 'bg-[#DCFCE7]'
        : 'bg-[#F1F5F9]',
    iconColorClass: isSuspended
      ? 'text-[#B91C1C]'
      : key.includes('approved')
        ? 'text-[#059669]'
        : 'text-[#475569]',
    iconKind: isSuspended ? 'warning' : 'system',
    ctaLabel: 'View',
    primaryCta: false,
  };
}

const istDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function istDayIndex(timestampMs: number): number {
  const parts = istDayFormatter.format(new Date(timestampMs)).split('-').map(Number);
  return Math.floor(Date.UTC(parts[0] ?? 1970, (parts[1] ?? 1) - 1, parts[2] ?? 1) / 86_400_000);
}

export function getDayBucket(iso: string, nowMs: number): DayBucket {
  const dateMs = Date.parse(iso);
  if (Number.isNaN(dateMs)) return 'OLDER';
  const diffDays = istDayIndex(nowMs) - istDayIndex(dateMs);
  if (diffDays <= 0) return 'TODAY';
  if (diffDays === 1) return 'YESTERDAY';
  if (diffDays <= 7) return 'EARLIER THIS WEEK';
  return 'OLDER';
}

export function formatIstTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: IST_TIMEZONE,
  }).format(date);
}

export function formatRelativeIst(iso: string, nowMs: number): string {
  const date = new Date(iso);
  const dateMs = date.getTime();
  if (Number.isNaN(dateMs)) return iso;

  const diffMs = nowMs - dateMs;
  const diffMin = Math.floor(diffMs / 60_000);
  const dayDiff = istDayIndex(nowMs) - istDayIndex(dateMs);

  if (dayDiff <= 0 && diffMin >= 0) {
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin} min${diffMin === 1 ? '' : 's'} ago`;
    const hours = Math.floor(diffMin / 60);
    return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  }

  if (dayDiff === 1) {
    const time = new Intl.DateTimeFormat('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: IST_TIMEZONE,
    }).format(date);
    return `Yesterday, ${time}`;
  }

  if (dayDiff > 1 && dayDiff <= 7) {
    return `${dayDiff} days ago`;
  }

  return formatIstTimestamp(iso);
}
