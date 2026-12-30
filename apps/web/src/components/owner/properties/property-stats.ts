import {
  sharingLabel,
  type OwnerPropertyDetail,
  type PropertyStatus,
} from '../../../lib/properties-api';
import type { PropertyImageRecord } from '../../../lib/property-images-api';

export type PropertyFilter = 'all' | 'approved' | 'in_review' | 'draft';

export type PropertyBadgeMeta = {
  label: string;
  pillClass: string;
  dotClass: string;
  overlayClass: string;
};

export const STATUS_BADGE: Record<PropertyStatus, PropertyBadgeMeta> = {
  approved: {
    label: 'Live',
    pillClass: 'bg-[#DCFCE7] text-[#047857]',
    dotClass: 'bg-[#10B981]',
    overlayClass: 'bg-white/92 text-[#065F46]',
  },
  pending_review: {
    label: 'In review',
    pillClass: 'bg-[#FEF3C7] text-[#92400E]',
    dotClass: 'bg-[#F59E0B]',
    overlayClass: 'bg-white/92 text-[#92400E]',
  },
  changes_requested: {
    label: 'Changes requested',
    pillClass: 'bg-[#FEF3C7] text-[#92400E]',
    dotClass: 'bg-[#F59E0B]',
    overlayClass: 'bg-white/92 text-[#92400E]',
  },
  draft: {
    label: 'Draft',
    pillClass: 'bg-[#F1F5F9] text-[#475569]',
    dotClass: 'bg-[#64748B]',
    overlayClass: 'bg-white/92 text-[#334155]',
  },
  rejected: {
    label: 'Rejected',
    pillClass: 'bg-[#FEE2E2] text-[#991B1B]',
    dotClass: 'bg-[#EF4444]',
    overlayClass: 'bg-white/92 text-[#991B1B]',
  },
  suspended: {
    label: 'Suspended',
    pillClass: 'bg-[#FEE2E2] text-[#991B1B]',
    dotClass: 'bg-[#EF4444]',
    overlayClass: 'bg-white/92 text-[#991B1B]',
  },
  archived: {
    label: 'Archived',
    pillClass: 'bg-[#F1F5F9] text-[#475569]',
    dotClass: 'bg-[#94A3B8]',
    overlayClass: 'bg-white/92 text-[#475569]',
  },
};

export function matchesPropertyFilter(prop: OwnerPropertyDetail, filter: PropertyFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'approved':
      return prop.status === 'approved';
    case 'in_review':
      return prop.status === 'pending_review' || prop.status === 'changes_requested';
    case 'draft':
      return prop.status === 'draft';
  }
}

export function matchesPropertyQuery(prop: OwnerPropertyDetail, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const haystacks = [
    prop.name,
    prop.slug.replace(/-/g, ' '),
    prop.location?.public_address_text ?? '',
    prop.location?.landmark ?? '',
    prop.location?.private_full_address ?? '',
  ];
  return haystacks.some((text) => text.toLowerCase().includes(q));
}

export type PropertyMetrics = {
  activeRooms: number;
  activeImages: number;
  coverImage: PropertyImageRecord | null;
  totalBeds: number;
  openBeds: number;
  occupiedBeds: number;
  minRent: number | null;
  primarySharing: string | null;
  localityLine: string;
};

export function getPropertyMetrics(prop: OwnerPropertyDetail): PropertyMetrics {
  const activeRoomList = prop.rooms.filter((room) => room.is_active);
  const activeImageList = prop.images.filter((image) => image.is_active);
  const coverImage =
    activeImageList.find((image) => image.is_cover) ?? activeImageList[0] ?? null;

  const totalBeds = activeRoomList.reduce((sum, room) => sum + Math.max(0, room.total_beds), 0);
  const openBeds = activeRoomList.reduce(
    (sum, room) => sum + Math.max(0, Math.min(room.total_beds, room.available_beds)),
    0,
  );
  const occupiedBeds = Math.max(0, totalBeds - openBeds);

  const sortedByRent = [...activeRoomList].sort((a, b) => a.monthly_rent - b.monthly_rent);
  const lowestRoom = sortedByRent[0] ?? null;
  const uniqueSharing = [...new Set(activeRoomList.map((room) => sharingLabel(room.sharing_type)))];
  let primarySharing: string | null = null;
  if (uniqueSharing.length === 1) {
    primarySharing = `${uniqueSharing[0]} sharing`;
  } else if (uniqueSharing.length === 2) {
    primarySharing = `${uniqueSharing[0]} & ${uniqueSharing[1]!.toLowerCase()}`;
  } else if (uniqueSharing.length > 2) {
    primarySharing = `${uniqueSharing[0]} +${uniqueSharing.length - 1} more`;
  }

  return {
    activeRooms: activeRoomList.length,
    activeImages: activeImageList.length,
    coverImage,
    totalBeds,
    openBeds,
    occupiedBeds,
    minRent: lowestRoom ? lowestRoom.monthly_rent : null,
    primarySharing,
    localityLine: prop.location?.public_address_text || 'Location not set',
  };
}

export type PortfolioSummary = {
  total: number;
  live: number;
  inReview: number;
  drafts: number;
  verifiedCount: number;
  livePct: number;
  totalBeds: number;
  openBeds: number;
  roomTypes: number;
  totalPhotos: number;
  coversActive: number;
  sharingSummary: string;
};

function formatSharingSummary(types: string[]): string {
  if (types.length === 0) return 'No rooms added yet';
  if (types.length === 1) return `${types[0]} sharing`;
  if (types.length === 2) return `${types[0]} & ${types[1]!.toLowerCase()} sharing`;
  const last = types[types.length - 1]!.toLowerCase();
  const rest = types
    .slice(0, -1)
    .map((label, idx) => (idx === 0 ? label : label.toLowerCase()));
  return `${rest.join(', ')} & ${last} sharing`;
}

export function summarizeProperties(properties: OwnerPropertyDetail[]): PortfolioSummary {
  let live = 0;
  let inReview = 0;
  let drafts = 0;
  let verifiedCount = 0;
  let totalBeds = 0;
  let openBeds = 0;
  let roomTypes = 0;
  let totalPhotos = 0;
  let coversActive = 0;
  const sharingSet = new Set<string>();

  for (const prop of properties) {
    if (prop.status === 'approved') live += 1;
    if (prop.status === 'pending_review' || prop.status === 'changes_requested') inReview += 1;
    if (prop.status === 'draft') drafts += 1;
    if (prop.verification_status === 'verified') verifiedCount += 1;

    for (const room of prop.rooms) {
      if (room.is_active) sharingSet.add(sharingLabel(room.sharing_type));
    }

    const metrics = getPropertyMetrics(prop);
    totalBeds += metrics.totalBeds;
    openBeds += metrics.openBeds;
    roomTypes += metrics.activeRooms;
    totalPhotos += metrics.activeImages;
    if (metrics.coverImage) coversActive += 1;
  }

  const total = properties.length;
  const livePct = total > 0 ? Math.round((live / total) * 100) : 0;

  return {
    total,
    live,
    inReview,
    drafts,
    verifiedCount,
    livePct,
    totalBeds,
    openBeds,
    roomTypes,
    totalPhotos,
    coversActive,
    sharingSummary: formatSharingSummary([...sharingSet]),
  };
}

export type RoomTypeBreakdown = {
  sharingType: OwnerPropertyDetail['rooms'][number]['sharing_type'];
  label: string;
  count: number;
  totalBeds: number;
  openBeds: number;
  minRent: number;
  maxRent: number;
};

export function summarizeRoomTypes(properties: OwnerPropertyDetail[]): RoomTypeBreakdown[] {
  const map = new Map<OwnerPropertyDetail['rooms'][number]['sharing_type'], RoomTypeBreakdown>();

  for (const prop of properties) {
    for (const room of prop.rooms) {
      if (!room.is_active) continue;
      const existing = map.get(room.sharing_type);
      const safeTotal = Math.max(0, room.total_beds);
      const safeOpen = Math.max(0, Math.min(room.total_beds, room.available_beds));
      if (existing) {
        existing.count += 1;
        existing.totalBeds += safeTotal;
        existing.openBeds += safeOpen;
        existing.minRent = Math.min(existing.minRent, room.monthly_rent);
        existing.maxRent = Math.max(existing.maxRent, room.monthly_rent);
      } else {
        map.set(room.sharing_type, {
          sharingType: room.sharing_type,
          label: sharingLabel(room.sharing_type),
          count: 1,
          totalBeds: safeTotal,
          openBeds: safeOpen,
          minRent: room.monthly_rent,
          maxRent: room.monthly_rent,
        });
      }
    }
  }

  const order: Record<OwnerPropertyDetail['rooms'][number]['sharing_type'], number> = {
    single: 1,
    double: 2,
    triple: 3,
    four: 4,
  };
  return [...map.values()].sort((a, b) => order[a.sharingType] - order[b.sharingType]);
}
