"use client";

// NYT Software Solutions, shown quietly wherever a business's own logo is.
// Light and low-key on purpose: a line on every screen, and one friendly
// card for guests at the end of the menu and after they order (the moments
// they're happiest with the café and have time to read).

import { ArrowUpRightIcon } from "@/components/icons";

import { PlatformMark } from "@/components/brand/wordmark";
import { useTenantBrand } from "@/components/brand/tenant-brand";
import { PLATFORM, nytLink, type PromoPlacement } from "@/lib/brand";
import { useI18n } from "@/lib/customer/i18n";
import { cn } from "@/lib/utils";

const external = { target: "_blank", rel: "noopener" } as const;

/** "Powered by NYT Software Solutions", linking to the NYT website. For staff pages (English). */
export function PoweredByNyt({ placement, className }: { placement: PromoPlacement; className?: string }) {
  return (
    <a
      href={nytLink(placement)}
      {...external}
      className={cn("inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground", className)}>
      Powered by <PlatformMark className="h-2.5 opacity-80" />
      <span>{PLATFORM.company}</span>
    </a>
  );
}

/** The same line for guests, in their language. */
export function GuestPoweredBy({ placement, className }: { placement: PromoPlacement; className?: string }) {
  const { t } = useI18n();
  return (
    <a
      href={nytLink(placement)}
      {...external}
      className={cn(
        "mx-auto flex w-fit items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs text-muted-foreground transition-colors hover:text-foreground",
        className,
      )}>
      <PlatformMark className="h-2.5 opacity-70" />
      {t("poweredBy", { company: PLATFORM.company })}
    </a>
  );
}

/** One friendly card for guests: café owners eating here are the best leads. */
export function GuestNytCard({ placement, className }: { placement: PromoPlacement; className?: string }) {
  const { t } = useI18n();
  return (
    <aside aria-label={PLATFORM.company} className={cn("rounded-3xl bg-card p-6 shadow-soft", className)}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-soft">
          <PlatformMark className="h-3" />
        </span>
        <p className="text-xs font-medium text-muted-foreground">{PLATFORM.company}</p>
      </div>
      <p className="mt-3.5 text-[0.9375rem] font-semibold text-foreground">{t("nytTitle")}</p>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t("nytBody", { company: PLATFORM.company })}</p>
      <a
        href={nytLink(placement)}
        {...external}
        className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-highlight px-4 text-sm font-medium text-highlight-foreground transition-colors hover:bg-primary/15 focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none">
        {t("nytCta", { site: PLATFORM.websiteLabel })}
        <ArrowUpRightIcon className="size-4" aria-hidden />
      </a>
    </aside>
  );
}

/**
 * Bottom of the staff sidebar, for a business's people: who made the system
 * and where to find more. Hidden when the sidebar is folded to icons, and for
 * platform admins (it's their own company).
 */
export function SidebarNytCard() {
  const tenant = useTenantBrand();
  if (!tenant) return null;
  return (
    <a
      href={nytLink("staff-sidebar")}
      {...external}
      className="group mx-1 mb-1 block rounded-2xl bg-sidebar-accent/70 px-3.5 py-3.5 transition-[background-color,box-shadow] hover:bg-sidebar-accent hover:shadow-soft group-data-[collapsible=icon]:hidden">
      <span className="flex items-center gap-2">
        <PlatformMark className="h-3" />
        <span className="truncate text-[11px] font-medium text-sidebar-muted">{PLATFORM.company}</span>
      </span>
      <span className="mt-1.5 block text-xs leading-snug text-sidebar-foreground">Need help, or more tools for your business?</span>
      <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-sidebar-primary">
        {PLATFORM.websiteLabel}
        <ArrowUpRightIcon className="size-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden />
      </span>
    </a>
  );
}
