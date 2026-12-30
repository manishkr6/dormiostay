import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { UnifiedPropertyCard, UnifiedPropertyCardSkeleton } from '../property/UnifiedPropertyCard';

export interface StayCardProps {
  item: PublicPropertySearchItem;
  budgetActive?: boolean;
  /** Only used without the saved-properties provider (isolated previews and tests). */
  onSaveAttempt?: ((item: PublicPropertySearchItem) => void) | undefined;
}

/** Homepage listing card, backed by the shared full-bleed `UnifiedPropertyCard`. */
export function StayCard({ item, budgetActive = false, onSaveAttempt }: StayCardProps) {
  return (
    <UnifiedPropertyCard
      item={item}
      headingLevel="h3"
      hasActiveRoomFilters={budgetActive}
      onSaveAttempt={onSaveAttempt}
    />
  );
}

/** Same proportions as `StayCard`, so results replace it without a jump. */
export function StayCardSkeleton({ className }: { className?: string | undefined }) {
  return <UnifiedPropertyCardSkeleton className={className} />;
}
