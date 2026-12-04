import { cn } from '../../lib/utils';

export type BrandWordmarkVariant = 'light' | 'dark';
export type BrandWordmarkSize = 'sm' | 'md' | 'lg' | 'xl';

export interface BrandWordmarkProps {
  variant?: BrandWordmarkVariant;
  size?: BrandWordmarkSize;
  showPeriod?: boolean;
  showLogo?: boolean;
  logoClassName?: string;
  className?: string;
}

const SIZE_CLASSES: Record<BrandWordmarkSize, string> = {
  sm: 'text-lg leading-none',
  md: 'text-2xl leading-none',
  lg: 'text-3xl sm:text-4xl leading-tight',
  xl: 'text-2xl sm:text-[34px] leading-tight',
};

export function BrandWordmark({
  variant = 'light',
  size = 'md',
  showPeriod = false,
  showLogo = false,
  logoClassName,
  className,
}: BrandWordmarkProps) {
  const dormioClass = variant === 'dark' ? 'text-brand-dormio-dark' : 'text-brand-dormio-light';
  const stayClass = variant === 'dark' ? 'text-brand-stay-dark' : 'text-brand-stay-light';

  const wordmark = (
    <span
      className={cn('inline font-heading font-bold tracking-tight', SIZE_CLASSES[size], className)}
    >
      <span className="sr-only">DormioStay</span>
      <span aria-hidden="true" className={dormioClass}>
        Dormio
      </span>
      <span aria-hidden="true" className={stayClass}>
        Stay
      </span>
      {showPeriod && <span className={stayClass}>.</span>}
    </span>
  );

  if (!showLogo) {
    return wordmark;
  }

  return (
    <span className="inline-flex items-center gap-2.5">
      <img
        src="/assets/dormiostay-logo.png"
        alt=""
        width={40}
        height={40}
        className={cn('h-9 w-9 rounded-full object-contain', logoClassName)}
      />
      {wordmark}
    </span>
  );
}
