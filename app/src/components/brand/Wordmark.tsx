import React from 'react';
import { cn } from '@/lib/utils';
import { PLATFORM, useTenantBrand } from '@/lib/tenant-brand';

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
}

/**
 * The till's logo: the business's own once the device is set up for one of its
 * branches (its initials if it has no logo), NYT's mark before that.
 */
export const BrandLogo: React.FC<{ className?: string; glow?: boolean }> = ({ className, glow }) => {
  const brand = useTenantBrand();
  const shadow = glow ? 'shadow-[0_0_0_2px_rgb(252_236_4/0.45),0_4px_14px_rgb(0_0_0/0.25)]' : 'shadow-md';

  if (brand && !brand.logoSrc) {
    return (
      <span
        aria-label={brand.name}
        className={cn(
          'grid h-9 w-9 shrink-0 select-none place-items-center rounded-full bg-primary text-[13px] font-bold text-primary-foreground',
          shadow,
          className,
        )}
      >
        {initials(brand.name)}
      </span>
    );
  }

  return (
    <img
      src={brand?.logoSrc || PLATFORM.mark}
      alt={brand?.name || PLATFORM.company}
      draggable={false}
      className={cn(
        'h-9 w-9 shrink-0 select-none rounded-full object-contain',
        // NYT's mark is wide: give it a white tile with a little room.
        !brand && 'bg-white p-1',
        shadow,
        className,
      )}
    />
  );
};

/** Logo + business name, with the product underneath in small caps. */
export const Wordmark: React.FC<{
  tone?: 'onDark' | 'onLight';
  size?: 'md' | 'lg';
  className?: string;
  textClassName?: string;
}> = ({ tone = 'onDark', size = 'md', className, textClassName }) => {
  const brand = useTenantBrand();
  const lg = size === 'lg';
  return (
    <div className={cn('flex min-w-0 items-center', lg ? 'gap-3.5' : 'gap-2.5', className)}>
      <BrandLogo glow={tone === 'onDark'} className={lg ? 'h-12 w-12' : undefined} />
      <div className={cn('min-w-0 leading-none', textClassName)}>
        <p
          className={cn(
            'truncate font-bold tracking-tight',
            lg ? 'text-[22px]' : 'text-[17px]',
            tone === 'onDark' ? 'text-gold drop-shadow-[0_1px_0_rgb(0_0_0/0.25)]' : 'text-primary',
          )}
        >
          {brand?.name || PLATFORM.product}
        </p>
        <p
          className={cn(
            'mt-1 truncate font-semibold uppercase',
            lg ? 'text-[11px] tracking-[0.26em]' : 'text-[9.5px] tracking-[0.22em]',
            tone === 'onDark' ? 'text-sidebar-muted' : 'text-muted-foreground',
          )}
        >
          {brand ? PLATFORM.product : PLATFORM.company}
        </p>
      </div>
    </div>
  );
};
