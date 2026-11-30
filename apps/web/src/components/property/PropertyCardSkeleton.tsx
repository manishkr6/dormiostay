import { Skeleton } from '../ui/skeleton';
import { cn } from '../../lib/utils';

export function PropertyCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-label="Loading property listing"
      className={cn(
        'flex flex-col overflow-hidden rounded-2xl border border-slate-300 bg-surface shadow-card',
        className,
      )}
    >
      {/* 4:3 Image Skeleton */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface-muted">
        <Skeleton label="Loading property photo" className="h-full w-full rounded-none" />
        <div className="absolute top-3 left-3 flex gap-2">
          <Skeleton label="Loading badge" className="h-5 w-16 rounded-full" />
        </div>
        <div className="absolute top-3 right-3">
          <Skeleton label="Loading button" className="h-9 w-9 rounded-full" />
        </div>
      </div>

      {/* Body Skeleton */}
      <div className="flex flex-1 flex-col p-4 space-y-3">
        {/* Title skeleton */}
        <Skeleton label="Loading title" className="h-6 w-3/4 rounded-md" />

        {/* Distance skeleton */}
        <Skeleton label="Loading distance" className="h-4 w-1/2 rounded-md" />

        {/* Amenity pills skeleton */}
        <div className="flex gap-2 pt-2 border-t border-border/50">
          <Skeleton label="Loading amenity" className="h-6 w-14 rounded-md" />
          <Skeleton label="Loading amenity" className="h-6 w-16 rounded-md" />
          <Skeleton label="Loading amenity" className="h-6 w-14 rounded-md" />
        </div>

        {/* Price & availability footer skeleton */}
        <div className="flex items-center justify-between pt-3 border-t border-border/50">
          <div className="space-y-1">
            <Skeleton label="Loading price caption" className="h-3 w-16 rounded-sm" />
            <Skeleton label="Loading price" className="h-6 w-24 rounded-md" />
          </div>
          <Skeleton label="Loading status badge" className="h-7 w-20 rounded-md" />
        </div>
      </div>
    </div>
  );
}
