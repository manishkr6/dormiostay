import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { UnifiedPropertyCard } from '../property/UnifiedPropertyCard';

/** Present only while a working map is on screen beside the card. */
export interface ExploreStayCardMap {
  selected: boolean;
  highlighted: boolean;
  onHover: (id: string) => void;
  onUnhover: (id: string) => void;
  onSelect: (id: string) => void;
}

export interface ExploreStayCardProps {
  item: PublicPropertySearchItem;
  hasActiveRoomFilters?: boolean;
  isLcpPriority?: boolean;
  /** Campus chosen in the search, carried into the details page for its distance. */
  institutionId?: string | null | undefined;
  /** Links the card to its pin. "Show on map" is the keyboard way to choose one. */
  map?: ExploreStayCardMap | undefined;
}

/** Explore Stays card, backed by the shared full-bleed `UnifiedPropertyCard`. */
export function ExploreStayCard({
  item,
  hasActiveRoomFilters = false,
  isLcpPriority = false,
  institutionId,
  map,
}: ExploreStayCardProps) {
  return (
    <UnifiedPropertyCard
      id={`property-card-${item.id}`}
      item={item}
      headingLevel="h2"
      hasActiveRoomFilters={hasActiveRoomFilters}
      isLcpPriority={isLcpPriority}
      institutionId={institutionId}
      onShowOnMap={map?.onSelect}
      mapSelected={map?.selected ?? false}
      mapHighlighted={map?.highlighted ?? false}
      onMapHover={map?.onHover}
      onMapUnhover={map?.onUnhover}
    />
  );
}
