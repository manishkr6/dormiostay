import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { UnifiedPropertyCard } from '../property/UnifiedPropertyCard';

export interface SavedPropertyCardProps {
  item: PublicPropertySearchItem;
  headingLevel?: 'h2' | 'h3';
  layout?: 'grid' | 'list';
  className?: string;
}

/** Saved Stays card, backed by the shared full-bleed `UnifiedPropertyCard`. */
export function SavedPropertyCard({
  item,
  headingLevel = 'h2',
  layout = 'grid',
  className,
}: SavedPropertyCardProps) {
  return (
    <UnifiedPropertyCard
      item={item}
      headingLevel={headingLevel}
      layout={layout}
      className={className}
    />
  );
}
