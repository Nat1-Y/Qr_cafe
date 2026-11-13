import Logo from "@/components/layout/logo";
import { BRAND_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * Logo + two-line name: Amharic in the logo's gold, Latin in small caps below.
 * `onDark` for the terracotta sidebar / brand panel, `onLight` for cream pages.
 */
export function Wordmark({
  tone = "onDark",
  size = "md",
  className,
  textClassName,
}: {
  tone?: "onDark" | "onLight";
  size?: "md" | "lg";
  className?: string;
  /** Extra classes for the name block, e.g. hiding it in a collapsed sidebar. */
  textClassName?: string;
}) {
  const lg = size === "lg";
  return (
    <div className={cn("flex min-w-0 items-center", lg ? "gap-3.5" : "gap-2.5", className)}>
      <Logo
        className={cn(
          lg ? "size-12" : "size-9",
          tone === "onDark" ? "shadow-[0_0_0_2px_rgb(252_236_4/0.45),0_4px_14px_rgb(0_0_0/0.25)]" : "shadow-soft",
        )}
      />
      <div className={cn("min-w-0 leading-none", textClassName)}>
        <p
          lang="am"
          className={cn(
            "truncate font-[family-name:var(--font-ethiopic)] font-bold tracking-tight",
            lg ? "text-[22px]" : "text-[17px]",
            tone === "onDark" ? "text-gold drop-shadow-[0_1px_0_rgb(0_0_0/0.25)]" : "text-primary",
          )}>
          {BRAND_NAME.am}
        </p>
        <p
          className={cn(
            "mt-1 truncate font-semibold uppercase",
            lg ? "text-[11px] tracking-[0.26em]" : "text-[9.5px] tracking-[0.22em]",
            tone === "onDark" ? "text-sidebar-muted" : "text-muted-foreground",
          )}>
          {BRAND_NAME.en}
        </p>
      </div>
    </div>
  );
}
