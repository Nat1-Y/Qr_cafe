"use client";

import { BrandBadge } from "@/components/brand/brand-badge";
import { PlatformMark } from "@/components/brand/wordmark";
import { useTenantBrand } from "@/components/brand/tenant-brand";
import { cn } from "@/lib/utils";

/** The signed-in business's round badge, or the platform's NYT mark. */
export default function Logo({ className }: { className?: string }) {
  const tenant = useTenantBrand();
  if (tenant) return <BrandBadge src={tenant.logoSrc} name={tenant.name} className={cn("size-11 text-sm", className)} />;
  return (
    <span className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-white shadow-soft", className)}>
      <PlatformMark className="h-[34%]" />
    </span>
  );
}
