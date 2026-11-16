"use client";

import { BrandBadge } from "@/components/brand/brand-badge";
import { useTenantBrand } from "@/components/brand/tenant-brand";
import { PLATFORM } from "@/lib/brand";
import { cn } from "@/lib/utils";

/** The NYT letters on their own: the platform's compact sign. */
export function PlatformMark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny static transparent PNG
    <img src={PLATFORM.mark} alt="NYT" width={396} height={166} className={cn("h-6 w-auto shrink-0 select-none", className)} />
  );
}

/**
 * Logo + name at the top of the sidebar and sign-in pages. Shows the signed-in
 * business (a big logo or its initials, and just its name); otherwise the platform: the NYT
 * mark with "QR Café" and the company name.
 */
export function Wordmark({
  size = "md",
  className,
  textClassName,
  forcePlatform = false,
}: {
  size?: "md" | "lg";
  className?: string;
  /** Extra classes for the name block, e.g. hiding it in a collapsed sidebar. */
  textClassName?: string;
  /** Always the platform's look (e.g. the main sign-in page). */
  forcePlatform?: boolean;
}) {
  const tenant = useTenantBrand();
  const lg = size === "lg";

  if (tenant && !forcePlatform) {
    return (
      <div className={cn("flex min-w-0 items-center", lg ? "gap-4" : "gap-3", className)}>
        <BrandBadge
          src={tenant.logoSrc}
          name={tenant.name}
          // In the folded sidebar the badge shrinks a little so it still fits the icon rail.
          className={lg ? "size-20 text-2xl" : "size-12 text-base group-data-[collapsible=icon]:size-10"}
        />
        <p
          className={cn(
            "min-w-0 truncate leading-tight font-semibold tracking-tight text-foreground",
            lg ? "text-2xl" : "text-base",
            textClassName,
          )}>
          {tenant.name}
        </p>
      </div>
    );
  }

  return (
    <div className={cn("flex min-w-0 items-center", lg ? "gap-3.5" : "gap-2.5", className)}>
      <span className={cn("inline-flex shrink-0 items-center justify-center", lg ? "w-14" : "w-9")}>
        <PlatformMark className={lg ? "h-6" : "h-[15px]"} />
      </span>
      <div className={cn("min-w-0 leading-none", textClassName)}>
        <p className={cn("truncate font-semibold tracking-tight text-foreground", lg ? "text-xl" : "text-[15px]")}>{PLATFORM.product}</p>
        <p className={cn("mt-1 truncate font-medium text-muted-foreground", lg ? "text-xs tracking-[0.02em]" : "text-[10.5px]")}>
          {PLATFORM.company}
        </p>
      </div>
    </div>
  );
}
