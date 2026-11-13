import React from 'react';
import { cn } from '@/lib/utils';

export const BRAND_NAME = { am: 'ፍቅሬ ኩንስፓኛ', en: 'Fikre Kunspagna' } as const;

const ETHIOPIC = { fontFamily: '"Noto Sans Ethiopic Variable", "Nyala", sans-serif' } as const;

/** Round café badge (public/assets/logo.png). */
export const BrandLogo: React.FC<{ className?: string; glow?: boolean }> = ({ className, glow }) => (
  <img
    src="/assets/logo.png?v=9"
    alt="Logo"
    draggable={false}
    className={cn(
      'h-9 w-9 shrink-0 select-none rounded-full object-contain',
      glow ? 'shadow-[0_0_0_2px_rgb(252_236_4/0.45),0_4px_14px_rgb(0_0_0/0.25)]' : 'shadow-md',
      className,
    )}
  />
);

/** Logo + Amharic name in the logo's gold + Latin spelling in small caps. */
export const Wordmark: React.FC<{
  tone?: 'onDark' | 'onLight';
  size?: 'md' | 'lg';
  className?: string;
  textClassName?: string;
}> = ({ tone = 'onDark', size = 'md', className, textClassName }) => {
  const lg = size === 'lg';
  return (
    <div className={cn('flex min-w-0 items-center', lg ? 'gap-3.5' : 'gap-2.5', className)}>
      <BrandLogo glow={tone === 'onDark'} className={lg ? 'h-12 w-12' : undefined} />
      <div className={cn('min-w-0 leading-none', textClassName)}>
        <p
          lang="am"
          style={ETHIOPIC}
          className={cn(
            'truncate font-bold tracking-tight',
            lg ? 'text-[22px]' : 'text-[17px]',
            tone === 'onDark' ? 'text-gold drop-shadow-[0_1px_0_rgb(0_0_0/0.25)]' : 'text-primary',
          )}
        >
          {BRAND_NAME.am}
        </p>
        <p
          className={cn(
            'mt-1 truncate font-semibold uppercase',
            lg ? 'text-[11px] tracking-[0.26em]' : 'text-[9.5px] tracking-[0.22em]',
            tone === 'onDark' ? 'text-sidebar-muted' : 'text-muted-foreground',
          )}
        >
          {BRAND_NAME.en}
        </p>
      </div>
    </div>
  );
};
